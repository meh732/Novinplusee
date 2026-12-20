import React, { useMemo, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import {
  calculateWarehouseMovements,
  calculateWarehouseItemCardex,
  calculateContactCardex,
  calculateBankCardex,
  traceLabelLifecycle,
  type WarehouseCardexMovementKind,
} from '../../utils/financialCalculations';
import { getLabelReferenceCode, getWarehouseFullPath } from '../../utils/warehouseUtils';
import { getProductDisplayUnit } from '../../utils/productUnits';
import { formatCurrency, numberToWordsPersian } from '../../utils/dateUtils';
import {
  exportStructuredExcel,
  exportStructuredPdf,
  printStructuredReport,
  type ExcelSheetDefinition,
  type ExportColumn,
  type PdfReportDefinition,
} from '../../utils/reportExportUtils';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import { ShamsiDateInput } from '../common/ShamsiDateInput';
import { FabricLabelPrintModal } from './FabricLabelPrintModal';
import { BarcodeTraceScannerModal } from './BarcodeTraceScannerModal';
import type { FabricLabel } from '../../types/accounting';
import {
  ArrowLeftRight,
  Package,
  Users,
  Landmark,
  FileSpreadsheet,
  FileText,
  Search,
  Layers,
  SlidersHorizontal,
  RotateCcw,
  Download,
  ChevronDown,
  LayoutList,
  Table2,
  Printer,
  QrCode,
  Camera,
  X,
} from 'lucide-react';

export type StatementSection =
  | 'movements'
  | 'product_cardex'
  | 'trace'
  | 'contact_statement'
  | 'bank_statement';

interface WarehouseReportsTabProps {
  defaultSection?: StatementSection;
  initialWarehouseId?: string | null;
  warehouseOnly?: boolean;
}

const fmtQty = (n: number) =>
  Number.isInteger(n)
    ? n.toLocaleString('en-US')
    : Number(n.toFixed(2)).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

const getCardexBadgeStyle = (kind: WarehouseCardexMovementKind): string => {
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

export const WarehouseReportsTab: React.FC<WarehouseReportsTabProps> = ({
  defaultSection = 'product_cardex',
  initialWarehouseId = null,
  warehouseOnly = false,
}) => {
  const {
    warehouses,
    products,
    contacts,
    bankAccounts,
    invoices,
    vouchers,
    expenses,
    financialTransactions,
    cheques,
    fabricLabels,
    dispatchOrders,
    warehouseReceipts,
    warehouseTransfers,
    settings,
  } = useAccounting();

  const [section, setSection] = useState<StatementSection>(defaultSection);
  const [showFilters, setShowFilters] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [mobileViewMode, setMobileViewMode] = useState<'cards' | 'table'>('cards');
  const [traceQuery, setTraceQuery] = useState('');
  const [showTraceScanner, setShowTraceScanner] = useState(false);
  const [labelToPrint, setLabelToPrint] = useState<FabricLabel | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Common date & search filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Warehouse movement & cardex filters
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>(
    initialWarehouseId || 'all'
  );
  const [movementProductId, setMovementProductId] = useState<string>('all');
  const [movementDirection, setMovementDirection] = useState<'all' | 'in' | 'out'>('all');

  // Product cardex selection
  const [selectedProductId, setSelectedProductId] = useState<string>(() => products[0]?.id || '');

  // Contact statement selection & type filter
  const [selectedContactId, setSelectedContactId] = useState<string>(() => contacts[0]?.id || '');
  const [contactDocFilter, setContactDocFilter] = useState<
    'all' | 'invoices' | 'receipts_payments' | 'cheques'
  >('all');

  // Bank statement selection
  const [selectedBankId, setSelectedBankId] = useState<string>(() => bankAccounts[0]?.id || 'all');

  const activeProduct =
    products.find((p) => p.id === selectedProductId) || products[0] || null;
  const activeContact =
    contacts.find((c) => c.id === selectedContactId) || contacts[0] || null;
  const activeBank =
    selectedBankId === 'all'
      ? null
      : bankAccounts.find((b) => b.id === selectedBankId) || bankAccounts[0] || null;

  // 1. Warehouse In/Out Movements (includes Receipts, Labels, Inter-Warehouse Transfers, Dispatches, Direct, Stocktaking)
  const warehouseMovements = useMemo(
    () =>
      calculateWarehouseMovements(
        warehouses,
        products,
        invoices,
        fabricLabels,
        dispatchOrders,
        {
          warehouseId: selectedWarehouseId,
          productId: movementProductId,
          direction: movementDirection,
          fromDate: fromDate.trim() || undefined,
          toDate: toDate.trim() || undefined,
          search: searchQuery,
        },
        warehouseReceipts,
        warehouseTransfers
      ),
    [
      warehouses,
      products,
      invoices,
      fabricLabels,
      dispatchOrders,
      warehouseReceipts,
      warehouseTransfers,
      selectedWarehouseId,
      movementProductId,
      movementDirection,
      fromDate,
      toDate,
      searchQuery,
    ]
  );

  // 2. Pure Physical Warehouse Item Cardex (تاریخچه واقعی ورود و خروج کالا در انبار — بدون نمایش فاکتور مالی)
  const productCardex = useMemo(() => {
    if (!activeProduct) return null;
    return calculateWarehouseItemCardex(
      activeProduct,
      warehouses,
      invoices,
      fabricLabels,
      dispatchOrders,
      warehouseReceipts,
      warehouseTransfers,
      {
        warehouseId: selectedWarehouseId,
        fromDate: fromDate.trim() || undefined,
        toDate: toDate.trim() || undefined,
        search: searchQuery,
      }
    );
  }, [
    activeProduct,
    warehouses,
    invoices,
    fabricLabels,
    dispatchOrders,
    warehouseReceipts,
    warehouseTransfers,
    selectedWarehouseId,
    fromDate,
    toDate,
    searchQuery,
  ]);

  // 2b. Full Barcode / Reference Code Lifecycle Trace
  const traceResults = useMemo(() => {
    if (section !== 'trace' || !traceQuery.trim()) return [];
    return traceLabelLifecycle(
      traceQuery,
      fabricLabels,
      products,
      warehouses,
      warehouseReceipts,
      warehouseTransfers,
      dispatchOrders,
      invoices
    );
  }, [
    section,
    traceQuery,
    fabricLabels,
    products,
    warehouses,
    warehouseReceipts,
    warehouseTransfers,
    dispatchOrders,
    invoices,
  ]);

  // 3. Contact Statement
  const contactCardex = useMemo(() => {
    if (!activeContact) return null;
    const raw = calculateContactCardex(
      activeContact,
      invoices,
      vouchers,
      expenses,
      financialTransactions,
      cheques
    );
    const q = searchQuery.trim().toLowerCase();
    const filteredRows = raw.rows.filter((r) => {
      if (fromDate.trim() && r.date !== 'ابتدای دوره' && r.date < fromDate.trim()) return false;
      if (toDate.trim() && r.date !== 'ابتدای دوره' && r.date > toDate.trim()) return false;
      if (contactDocFilter === 'invoices') {
        if (
          r.documentType !== 'فاکتور فروش' &&
          r.documentType !== 'فاکتور خرید' &&
          r.documentType !== 'مرجوعی فروش' &&
          r.documentType !== 'مرجوعی خرید'
        ) {
          return false;
        }
      } else if (contactDocFilter === 'receipts_payments') {
        if (
          r.documentType !== 'واریز بانکی' &&
          r.documentType !== 'پرداخت بانکی' &&
          r.documentType !== 'دریافت نقدی' &&
          r.documentType !== 'پرداخت نقدی' &&
          r.documentType !== 'دریافت/پرداخت'
        ) {
          return false;
        }
      } else if (contactDocFilter === 'cheques') {
        if (r.documentType !== 'چک دریافتی' && r.documentType !== 'چک پرداختی') {
          return false;
        }
      }
      if (q) {
        const hay = `${r.documentType} ${r.documentNumber} ${r.description} ${r.accountOrBank || ''} ${r.referenceCode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return { ...raw, filteredRows };
  }, [
    activeContact,
    invoices,
    vouchers,
    expenses,
    financialTransactions,
    cheques,
    fromDate,
    toDate,
    contactDocFilter,
    searchQuery,
  ]);

  // 4. Bank Statement (Single or All Banks Summary)
  const bankCardex = useMemo(() => {
    if (!activeBank) return null;
    const raw = calculateBankCardex(
      activeBank,
      invoices,
      expenses,
      vouchers,
      financialTransactions,
      cheques
    );
    const q = searchQuery.trim().toLowerCase();
    const filteredRows = raw.rows.filter((r) => {
      if (fromDate.trim() && r.date !== 'ابتدای دوره' && r.date < fromDate.trim()) return false;
      if (toDate.trim() && r.date !== 'ابتدای دوره' && r.date > toDate.trim()) return false;
      if (q) {
        const hay = `${r.documentType} ${r.documentNumber} ${r.description} ${r.contactName || ''} ${r.trackingCode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return { ...raw, filteredRows };
  }, [
    activeBank,
    invoices,
    expenses,
    vouchers,
    financialTransactions,
    cheques,
    fromDate,
    toDate,
    searchQuery,
  ]);

  const allBanksSummary = useMemo(
    () =>
      bankAccounts.map((b) => {
        const c = calculateBankCardex(
          b,
          invoices,
          expenses,
          vouchers,
          financialTransactions,
          cheques
        );
        return {
          bank: b,
          ...c,
        };
      }),
    [bankAccounts, invoices, expenses, vouchers, financialTransactions, cheques]
  );

  // ---------- Export Definitions ----------

  const buildMovementsExport = (): {
    columns: ExportColumn[];
    rows: Record<string, string | number>[];
    totalsRow: Record<string, string | number>;
    sheet: ExcelSheetDefinition;
  } => {
    const columns: ExportColumn[] = [
      { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
      { header: 'تاریخ', key: 'date', align: 'center', width: 13 },
      { header: 'انبار / زیرانبار', key: 'warehousePath', align: 'right', width: 22 },
      { header: 'کد کالا', key: 'productCode', align: 'center', width: 12 },
      { header: 'نام کالا', key: 'productTitle', align: 'right', width: 24 },
      { header: 'رنگ', key: 'colorName', align: 'center', width: 12 },
      { header: 'بسته‌بندی', key: 'packageLabel', align: 'center', width: 11 },
      { header: 'کد QR / مرجع', key: 'qrOrRef', align: 'center', width: 18 },
      { header: 'کد ارجاع', key: 'referenceCode', align: 'center', width: 15 },
      { header: 'شرح حرکت انبار', key: 'documentType', align: 'right', width: 24 },
      { header: 'طرف‌حساب', key: 'contactName', align: 'right', width: 18 },
      { header: 'وارده', key: 'inQty', align: 'left', format: 'decimal', width: 12 },
      { header: 'صادره', key: 'outQty', align: 'left', format: 'decimal', width: 12 },
      { header: 'مانده خط به خط', key: 'runningBalance', align: 'left', format: 'decimal', width: 15 },
      { header: 'واحد', key: 'unit', align: 'center', width: 10 },
    ];
    const rows = warehouseMovements.rows.map((r, i) => ({
      idx: i + 1,
      date: r.date,
      warehousePath: r.warehousePath,
      productCode: r.productCode,
      productTitle: r.productTitle,
      colorName: r.colorName,
      packageLabel: r.packageLabel,
      qrOrRef: r.qrOrRef,
      referenceCode: r.referenceCode || '-',
      documentType: r.documentType,
      contactName: r.contactName,
      inQty: r.inQty,
      outQty: r.outQty,
      runningBalance: r.runningBalance,
      unit: r.unit,
    }));
    const totalsRow = {
      idx: '',
      date: '',
      warehousePath: '',
      productCode: '',
      productTitle: 'جمع کل ورود و خروج انبار',
      colorName: '',
      packageLabel: '',
      qrOrRef: '',
      referenceCode: '',
      documentType: `${warehouseMovements.inCount} ورود / ${warehouseMovements.outCount} خروج`,
      contactName: '',
      inQty: warehouseMovements.totalInQty,
      outQty: warehouseMovements.totalOutQty,
      runningBalance: warehouseMovements.netBalance,
      unit: '',
    };
    const whLabel =
      selectedWarehouseId === 'all'
        ? 'همه انبارها و زیرانبارها'
        : getWarehouseFullPath(selectedWarehouseId, warehouses);
    const sheet: ExcelSheetDefinition = {
      sheetName: 'ورود و خروج انبارها',
      companyName: settings.companyName,
      reportTitle: 'گزارش دقیق ورود و خروج انبارها (با مانده خط به خط)',
      subtitle: `محدوده انبار: ${whLabel}${fromDate || toDate ? ` | بازه: ${fromDate || 'ابتدا'} تا ${toDate || 'امروز'}` : ''}`,
      metaPairs: [
        { label: 'انبار انتخابی', value: whLabel },
        { label: 'تعداد ردیف گردش', value: warehouseMovements.rows.length },
        { label: 'جمع کل وارده', value: fmtQty(warehouseMovements.totalInQty) },
        { label: 'جمع کل صادره', value: fmtQty(warehouseMovements.totalOutQty) },
      ],
      columns,
      rows,
      totalsRow,
    };
    return { columns, rows, totalsRow, sheet };
  };

  const buildProductCardexExport = (): {
    columns: ExportColumn[];
    rows: Record<string, string | number>[];
    totalsRow: Record<string, string | number>;
    sheet: ExcelSheetDefinition;
  } | null => {
    if (!activeProduct || !productCardex) return null;
    const whLabel =
      selectedWarehouseId === 'all'
        ? 'همه انبارها و زیرانبارها'
        : getWarehouseFullPath(selectedWarehouseId, warehouses);
    const columns: ExportColumn[] = [
      { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
      { header: 'تاریخ', key: 'date', align: 'center', width: 13 },
      { header: 'نوع حرکت انبار', key: 'movementLabel', align: 'right', width: 22 },
      { header: 'کد ارجاع', key: 'referenceCode', align: 'center', width: 15 },
      { header: 'شماره رسید / حواله / QR', key: 'documentRef', align: 'center', width: 22 },
      { header: 'انبار / زیرانبار', key: 'warehousePath', align: 'right', width: 20 },
      { header: 'بسته‌بندی', key: 'packageSummary', align: 'center', width: 16 },
      { header: 'طرف‌حساب / مسیر', key: 'counterparty', align: 'right', width: 22 },
      { header: `وارده (${activeProduct.unit})`, key: 'inQty', align: 'left', format: 'decimal', width: 13 },
      { header: `صادره (${activeProduct.unit})`, key: 'outQty', align: 'left', format: 'decimal', width: 13 },
      { header: `مانده لحظه‌ای (${activeProduct.unit})`, key: 'runningBalance', align: 'left', format: 'decimal', width: 15 },
    ];
    const rows = productCardex.rows.map((r, i) => ({
      idx: i + 1,
      date: r.date,
      movementLabel: r.movementLabel,
      referenceCode: r.referenceCode || '-',
      documentRef: r.documentRef,
      warehousePath: r.warehousePath,
      packageSummary: r.packageSummary,
      counterparty: [r.counterparty, r.notes].filter(Boolean).join(' — '),
      inQty: r.inQty,
      outQty: r.outQty,
      runningBalance: r.runningBalance,
    }));
    const totalsRow = {
      idx: '',
      date: '',
      movementLabel: 'جمع کل ورود و خروج کاردکس انبار',
      referenceCode: '',
      documentRef: '',
      warehousePath: whLabel,
      packageSummary:
        productCardex.inStockLabelsCount > 0 ? `${productCardex.inStockLabelsCount} لیبل موجود` : '',
      counterparty: '',
      inQty: productCardex.initialStock + productCardex.totalInQty,
      outQty: productCardex.totalOutQty,
      runningBalance: productCardex.currentBalance,
    };
    const sheet: ExcelSheetDefinition = {
      sheetName: `کاردکس ${activeProduct.title}`,
      companyName: settings.companyName,
      reportTitle: `کاردکس تاریخچه ورود و خروج کالا — ${activeProduct.title}`,
      subtitle: `کد کالا: ${activeProduct.code} | واحد: ${getProductDisplayUnit(activeProduct)} | انبار: ${whLabel}`,
      metaPairs: [
        { label: 'نام کالا', value: activeProduct.title },
        { label: 'انبار انتخابی', value: whLabel },
        { label: 'موجودی اول دوره', value: `${fmtQty(productCardex.initialStock)} ${activeProduct.unit}` },
        { label: 'مانده فعلی انبار', value: `${fmtQty(productCardex.currentBalance)} ${activeProduct.unit}` },
      ],
      columns,
      rows,
      totalsRow,
      footerNote:
        productCardex.inStockLabelsCount > 0
          ? `تعداد لیبل‌های موجود در انبار: ${productCardex.inStockLabelsCount} طاقه/کامپکت (${productCardex.inStockLabelsWeight} کیلوگرم)`
          : undefined,
    };
    return { columns, rows, totalsRow, sheet };
  };

  const buildContactStatementExport = (): {
    columns: ExportColumn[];
    rows: Record<string, string | number>[];
    totalsRow: Record<string, string | number>;
    sheet: ExcelSheetDefinition;
  } | null => {
    if (!activeContact || !contactCardex) return null;
    const columns: ExportColumn[] = [
      { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
      { header: 'تاریخ', key: 'date', align: 'center', width: 13 },
      { header: 'نوع عملیات', key: 'documentType', align: 'center', width: 15 },
      { header: 'شماره مدرک', key: 'documentNumber', align: 'center', width: 13 },
      { header: 'بانک / صندوق / مرجع', key: 'accountOrBank', align: 'right', width: 20 },
      { header: 'شرح رویداد مالی', key: 'description', align: 'right', width: 34 },
      { header: `بدهکار (${settings.currency})`, key: 'debit', align: 'left', format: 'number', width: 16 },
      { header: `بستانکار (${settings.currency})`, key: 'credit', align: 'left', format: 'number', width: 16 },
      { header: `مانده خط به خط (${settings.currency})`, key: 'balance', align: 'left', format: 'number', width: 18 },
      { header: 'تشخیص', key: 'balanceType', align: 'center', width: 10 },
    ];
    const rows = contactCardex.filteredRows.map((r, i) => ({
      idx: i + 1,
      date: r.date,
      documentType: r.documentType,
      documentNumber: String(r.documentNumber),
      accountOrBank: [r.accountOrBank, r.referenceCode ? `(${r.referenceCode})` : '']
        .filter(Boolean)
        .join(' ') || '-',
      description: r.description,
      debit: r.debit,
      credit: r.credit,
      balance: r.balance,
      balanceType: r.balanceType,
    }));
    const totalsRow = {
      idx: '',
      date: '',
      documentType: '',
      documentNumber: '',
      accountOrBank: '',
      description: 'جمع کل گردش و مانده نهایی صورتحساب',
      debit: contactCardex.totalDebit,
      credit: contactCardex.totalCredit,
      balance: contactCardex.finalBalance,
      balanceType: contactCardex.finalBalanceType,
    };
    const sheet: ExcelSheetDefinition = {
      sheetName: `صورتحساب ${activeContact.name}`,
      companyName: settings.companyName,
      reportTitle: `صورتحساب ریز گردش طرف‌حساب — ${activeContact.name}`,
      subtitle: `کد شخص: ${activeContact.code} | تلفن: ${activeContact.mobile || activeContact.phone || '-'}`,
      metaPairs: [
        { label: 'نام طرف‌حساب', value: activeContact.name },
        { label: 'کد شخص', value: activeContact.code },
        { label: 'مانده اول دوره', value: formatCurrency(contactCardex.initialBalance, settings.currency) },
        {
          label: 'مانده نهایی',
          value: `${formatCurrency(contactCardex.finalBalance, settings.currency)} (${contactCardex.finalBalanceType})`,
        },
      ],
      columns,
      rows,
      totalsRow,
      footerNote: `مانده نهایی به حروف: ${numberToWordsPersian(contactCardex.finalBalance)} ${settings.currency} (${contactCardex.finalBalanceType})`,
    };
    return { columns, rows, totalsRow, sheet };
  };

  const buildBankStatementExport = (): {
    columns: ExportColumn[];
    rows: Record<string, string | number>[];
    totalsRow: Record<string, string | number>;
    sheet: ExcelSheetDefinition;
  } => {
    if (activeBank && bankCardex) {
      const columns: ExportColumn[] = [
        { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
        { header: 'تاریخ', key: 'date', align: 'center', width: 13 },
        { header: 'نوع عملیات', key: 'documentType', align: 'center', width: 18 },
        { header: 'شماره مدرک', key: 'documentNumber', align: 'center', width: 14 },
        { header: 'طرف‌حساب', key: 'contactName', align: 'right', width: 18 },
        { header: 'شرح واریز / برداشت', key: 'description', align: 'right', width: 34 },
        { header: `واریز (${settings.currency})`, key: 'inflow', align: 'left', format: 'number', width: 16 },
        { header: `برداشت (${settings.currency})`, key: 'outflow', align: 'left', format: 'number', width: 16 },
        { header: `مانده لحظه‌ای (${settings.currency})`, key: 'balance', align: 'left', format: 'number', width: 18 },
      ];
      const rows = bankCardex.filteredRows.map((r, i) => ({
        idx: i + 1,
        date: r.date,
        documentType: r.documentType,
        documentNumber: String(r.documentNumber),
        contactName: r.contactName || '-',
        description: r.description,
        inflow: r.inflow,
        outflow: r.outflow,
        balance: r.balance,
      }));
      const totalsRow = {
        idx: '',
        date: '',
        documentType: '',
        documentNumber: '',
        contactName: '',
        description: 'جمع کل واریز، برداشت و موجودی نهایی حساب',
        inflow: bankCardex.totalInflow,
        outflow: bankCardex.totalOutflow,
        balance: bankCardex.currentBalance,
      };
      const sheet: ExcelSheetDefinition = {
        sheetName: `گردش ${activeBank.title}`,
        companyName: settings.companyName,
        reportTitle: `صورتحساب گردش و مانده خط به خط — ${activeBank.title}`,
        subtitle: `کد حساب: ${activeBank.code} | شماره حساب/کارت: ${activeBank.accountNumber || activeBank.cardNumber || '-'}`,
        metaPairs: [
          { label: 'عنوان حساب', value: activeBank.title },
          { label: 'موجودی اول دوره', value: formatCurrency(bankCardex.initialBalance, settings.currency) },
          { label: 'جمع واریزی‌ها', value: formatCurrency(bankCardex.totalInflow, settings.currency) },
          { label: 'موجودی نهایی', value: formatCurrency(bankCardex.currentBalance, settings.currency) },
        ],
        columns,
        rows,
        totalsRow,
        footerNote: `موجودی نهایی به حروف: ${numberToWordsPersian(bankCardex.currentBalance)} ${settings.currency}`,
      };
      return { columns, rows, totalsRow, sheet };
    }

    // All banks summary
    const columns: ExportColumn[] = [
      { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
      { header: 'کد حساب', key: 'code', align: 'center', width: 12 },
      { header: 'عنوان بانک / صندوق / کارتخوان', key: 'title', align: 'right', width: 28 },
      { header: 'نوع', key: 'type', align: 'center', width: 13 },
      { header: 'موجودی اول دوره', key: 'initialBalance', align: 'left', format: 'number', width: 17 },
      { header: 'واریزی‌های دوره', key: 'periodInflow', align: 'left', format: 'number', width: 17 },
      { header: 'برداشت‌های دوره', key: 'totalOutflow', align: 'left', format: 'number', width: 17 },
      { header: `موجودی نهایی (${settings.currency})`, key: 'currentBalance', align: 'left', format: 'number', width: 19 },
    ];
    const rows = allBanksSummary.map((b, i) => ({
      idx: i + 1,
      code: b.bank.code,
      title: b.bank.title,
      type: b.bank.type === 'bank' ? 'بانک' : b.bank.type === 'cash' ? 'صندوق' : 'کارتخوان',
      initialBalance: b.initialBalance,
      periodInflow: b.periodInflow,
      totalOutflow: b.totalOutflow,
      currentBalance: b.currentBalance,
    }));
    const totalsRow = {
      idx: '',
      code: '',
      title: 'مجموع کل نقدینگی بانک‌ها و صندوق‌ها',
      type: '',
      initialBalance: allBanksSummary.reduce((s, b) => s + b.initialBalance, 0),
      periodInflow: allBanksSummary.reduce((s, b) => s + b.periodInflow, 0),
      totalOutflow: allBanksSummary.reduce((s, b) => s + b.totalOutflow, 0),
      currentBalance: allBanksSummary.reduce((s, b) => s + b.currentBalance, 0),
    };
    const sheet: ExcelSheetDefinition = {
      sheetName: 'خلاصه بانک و صندوق',
      companyName: settings.companyName,
      reportTitle: 'گزارش تجمیعی واریز، برداشت و موجودی تمام بانک‌ها و صندوق‌ها',
      columns,
      rows,
      totalsRow,
    };
    return { columns, rows, totalsRow, sheet };
  };

  // ---------- Action Handlers ----------

  const handleExportCurrentExcel = () => {
    if (section === 'movements') {
      const { sheet } = buildMovementsExport();
      exportStructuredExcel('گزارش-ورود-و-خروج-انبارها.xlsx', [sheet]);
    } else if (section === 'product_cardex') {
      const data = buildProductCardexExport();
      if (data && activeProduct) {
        exportStructuredExcel(`کاردکس-کالا-${activeProduct.code}.xlsx`, [data.sheet]);
      }
    } else if (section === 'contact_statement') {
      const data = buildContactStatementExport();
      if (data && activeContact) {
        exportStructuredExcel(`صورتحساب-${activeContact.name}.xlsx`, [data.sheet]);
      }
    } else if (section === 'bank_statement') {
      const { sheet } = buildBankStatementExport();
      exportStructuredExcel(
        activeBank ? `صورتحساب-بانک-${activeBank.code}.xlsx` : 'خلاصه-بانکها-و-صندوقها.xlsx',
        [sheet]
      );
    }
  };

  const buildCurrentPdfDefinition = (): PdfReportDefinition | null => {
    if (section === 'movements') {
      const { columns, rows, totalsRow, sheet } = buildMovementsExport();
      return {
        companyName: settings.companyName,
        reportTitle: sheet.reportTitle,
        subtitle: sheet.subtitle,
        fileName: 'گزارش-ورود-و-خروج-انبارها.pdf',
        landscape: true,
        metaPairs: sheet.metaPairs,
        summaryCards: [
          { label: 'جمع کل وارده', value: fmtQty(warehouseMovements.totalInQty), tone: 'positive' },
          { label: 'جمع کل صادره', value: fmtQty(warehouseMovements.totalOutQty), tone: 'negative' },
          { label: 'مانده خط آخر', value: fmtQty(warehouseMovements.netBalance), tone: 'accent' },
          { label: 'تعداد عملیات', value: `${warehouseMovements.rows.length} ردیف` },
        ],
        columns,
        rows,
        totalsRow,
        signatures: ['مسئول انبار (مهر و امضا)', 'مدیریت مالی و حسابداری'],
      };
    } else if (section === 'product_cardex') {
      const data = buildProductCardexExport();
      if (data && activeProduct && productCardex) {
        return {
          companyName: settings.companyName,
          reportTitle: data.sheet.reportTitle,
          subtitle: data.sheet.subtitle,
          fileName: `کاردکس-کالا-${activeProduct.code}.pdf`,
          landscape: true,
          metaPairs: data.sheet.metaPairs,
          summaryCards: [
            { label: 'موجودی اول دوره', value: `${fmtQty(productCardex.initialStock)} ${activeProduct.unit}` },
            { label: 'جمع وارده به انبار', value: `${fmtQty(productCardex.totalInQty)} ${activeProduct.unit}`, tone: 'positive' },
            { label: 'جمع صادره از انبار', value: `${fmtQty(productCardex.totalOutQty)} ${activeProduct.unit}`, tone: 'negative' },
            { label: 'مانده فعلی انبار', value: `${fmtQty(productCardex.currentBalance)} ${activeProduct.unit}`, tone: 'accent' },
          ],
          columns: data.columns,
          rows: data.rows,
          totalsRow: data.totalsRow,
          footerNote: data.sheet.footerNote,
          signatures: ['انباردار مسئول (امضا و تاریخ)', 'سرپرست انبار (مهر و امضا)'],
        };
      }
    } else if (section === 'contact_statement') {
      const data = buildContactStatementExport();
      if (data && activeContact && contactCardex) {
        return {
          companyName: settings.companyName,
          reportTitle: data.sheet.reportTitle,
          subtitle: data.sheet.subtitle,
          fileName: `صورتحساب-${activeContact.name}.pdf`,
          landscape: true,
          metaPairs: data.sheet.metaPairs,
          summaryCards: [
            { label: 'مانده اول دوره', value: formatCurrency(contactCardex.initialBalance, settings.currency) },
            { label: 'جمع بدهکار', value: formatCurrency(contactCardex.totalDebit, settings.currency), tone: 'negative' },
            { label: 'جمع بستانکار', value: formatCurrency(contactCardex.totalCredit, settings.currency), tone: 'positive' },
            {
              label: `مانده نهایی (${contactCardex.finalBalanceType})`,
              value: formatCurrency(contactCardex.finalBalance, settings.currency),
              tone: 'accent',
            },
          ],
          columns: data.columns,
          rows: data.rows,
          totalsRow: data.totalsRow,
          footerNote: data.sheet.footerNote,
          signatures: [`امور مالی ${settings.companyName}`, `تاییدیه طرف‌حساب ${activeContact.name}`],
        };
      }
    } else if (section === 'bank_statement') {
      const data = buildBankStatementExport();
      return {
        companyName: settings.companyName,
        reportTitle: data.sheet.reportTitle,
        subtitle: data.sheet.subtitle,
        fileName: activeBank ? `صورتحساب-بانک-${activeBank.code}.pdf` : 'خلاصه-بانکها-و-صندوقها.pdf',
        landscape: true,
        metaPairs: data.sheet.metaPairs,
        summaryCards: activeBank && bankCardex
          ? [
              { label: 'موجودی اول دوره', value: formatCurrency(bankCardex.initialBalance, settings.currency) },
              { label: 'واریزی‌های طی دوره', value: formatCurrency(bankCardex.periodInflow, settings.currency), tone: 'positive' },
              { label: 'برداشت‌های طی دوره', value: formatCurrency(bankCardex.totalOutflow, settings.currency), tone: 'negative' },
              { label: 'موجودی قطعی فعلی', value: formatCurrency(bankCardex.currentBalance, settings.currency), tone: 'accent' },
            ]
          : undefined,
        columns: data.columns,
        rows: data.rows,
        totalsRow: data.totalsRow,
        footerNote: data.sheet.footerNote,
        signatures: ['خزانه‌دار / حسابدار', 'مدیریت مالی'],
      };
    } else if (section === 'trace' && traceResults.length > 0) {
      const t = traceResults[0];
      return {
        companyName: settings.companyName,
        reportTitle: `گزارش رهگیری بارکد / کد ارجاع — ${t.referenceCode}`,
        subtitle: `کد QR: ${t.label.qrCode} | کالا: ${t.label.productTitle} | وزن: ${Number(t.label.weightKg).toFixed(2)} کیلوگرم`,
        fileName: `رهگیری-${t.referenceCode}.pdf`,
        landscape: true,
        metaPairs: [
          { label: 'کد ارجاع', value: t.referenceCode },
          { label: 'کد QR', value: t.label.qrCode },
          { label: 'انبار فعلی', value: t.currentWarehousePath },
          { label: 'وضعیت فعلی', value: t.label.status === 'dispatched' ? 'خارج‌شده' : t.label.status === 'reserved' ? 'رزرو حواله' : 'موجود در انبار' },
        ],
        columns: [
          { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
          { header: 'تاریخ', key: 'date', align: 'center', width: 13 },
          { header: 'رویداد / مرحله', key: 'title', align: 'right', width: 28 },
          { header: 'شماره مدرک', key: 'reference', align: 'center', width: 18 },
          { header: 'انبار / مسیر', key: 'warehousePath', align: 'right', width: 24 },
          { header: 'طرف‌حساب / توضیحات', key: 'details', align: 'right', width: 28 },
        ],
        rows: t.events.map((ev, i) => ({
          idx: i + 1,
          date: ev.date,
          title: ev.title,
          reference: ev.reference,
          warehousePath: ev.warehousePath || '-',
          details: [ev.counterparty, ev.details].filter(Boolean).join(' — ') || '-',
        })),
        signatures: ['انباردار مسئول', 'مدیریت کنترل موجودی'],
      };
    }
    return null;
  };

  const handleExportCurrentPdf = async () => {
    const def = buildCurrentPdfDefinition();
    if (!def) return;
    setIsExportingPdf(true);
    try {
      await exportStructuredPdf(def);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintCurrentReport = () => {
    const def = buildCurrentPdfDefinition();
    if (!def) return;
    printStructuredReport(def);
  };

  // Export ALL key statements in one comprehensive multi-sheet Excel workbook
  const handleExportMasterWorkbook = () => {
    const sheets: ExcelSheetDefinition[] = [];
    sheets.push(buildMovementsExport().sheet);

    // All Products Physical Cardex Summary Sheet
    const allProductsRows = products.map((p, idx) => {
      const c = calculateWarehouseItemCardex(
        p,
        warehouses,
        invoices,
        fabricLabels,
        dispatchOrders,
        warehouseReceipts,
        warehouseTransfers,
        { warehouseId: selectedWarehouseId }
      );
      return {
        idx: idx + 1,
        code: p.code,
        title: p.title,
        unit: getProductDisplayUnit(p),
        initialStock: c.initialStock,
        periodInQty: c.totalInQty,
        totalOutQty: c.totalOutQty,
        currentStock: c.currentBalance,
        rollsCount: c.inStockLabelsCount,
      };
    });
    sheets.push({
      sheetName: 'خلاصه کاردکس انبار کالاها',
      companyName: settings.companyName,
      reportTitle: 'خلاصه گردش فیزیکی ورود و خروج تمام کالاهای انبار',
      columns: [
        { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
        { header: 'کد کالا', key: 'code', align: 'center', width: 12 },
        { header: 'نام کالا', key: 'title', align: 'right', width: 26 },
        { header: 'واحد', key: 'unit', align: 'center', width: 16 },
        { header: 'موجودی اول دوره', key: 'initialStock', align: 'left', format: 'decimal', width: 14 },
        { header: 'وارده انبار', key: 'periodInQty', align: 'left', format: 'decimal', width: 13 },
        { header: 'صادره انبار', key: 'totalOutQty', align: 'left', format: 'decimal', width: 13 },
        { header: 'مانده فعلی انبار', key: 'currentStock', align: 'left', format: 'decimal', width: 14 },
        { header: 'تعداد لیبل موجود', key: 'rollsCount', align: 'center', format: 'number', width: 14 },
      ],
      rows: allProductsRows,
      totalsRow: {
        idx: '',
        code: '',
        title: 'مجموع کل کالاها',
        unit: '',
        initialStock: allProductsRows.reduce((s, r) => s + r.initialStock, 0),
        periodInQty: allProductsRows.reduce((s, r) => s + r.periodInQty, 0),
        totalOutQty: allProductsRows.reduce((s, r) => s + r.totalOutQty, 0),
        currentStock: allProductsRows.reduce((s, r) => s + r.currentStock, 0),
        rollsCount: allProductsRows.reduce((s, r) => s + r.rollsCount, 0),
      },
    });

    const prodExp = buildProductCardexExport();
    if (prodExp) sheets.push(prodExp.sheet);

    if (!warehouseOnly) {
      // All Contacts Summary Sheet
      const allContactsRows = contacts.map((c, idx) => {
        const card = calculateContactCardex(c, invoices, vouchers, expenses, financialTransactions, cheques);
        return {
          idx: idx + 1,
          code: c.code,
          name: c.name,
          phone: c.mobile || c.phone || '-',
          initialBalance: card.initialBalance,
          totalDebit: card.totalDebit,
          totalCredit: card.totalCredit,
          finalBalance: card.finalBalance,
          finalBalanceType: card.finalBalanceType,
        };
      });
      sheets.push({
        sheetName: 'خلاصه حساب اشخاص',
        companyName: settings.companyName,
        reportTitle: 'خلاصه گردش و مانده حساب تمام مشتریان و طرف‌حساب‌ها',
        columns: [
          { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
          { header: 'کد شخص', key: 'code', align: 'center', width: 12 },
          { header: 'نام شخص / مشتری', key: 'name', align: 'right', width: 26 },
          { header: 'تلفن', key: 'phone', align: 'center', width: 15 },
          { header: 'مانده اول دوره', key: 'initialBalance', align: 'left', format: 'number', width: 16 },
          { header: 'جمع بدهکار', key: 'totalDebit', align: 'left', format: 'number', width: 16 },
          { header: 'جمع بستانکار', key: 'totalCredit', align: 'left', format: 'number', width: 16 },
          { header: 'مانده نهایی', key: 'finalBalance', align: 'left', format: 'number', width: 16 },
          { header: 'تشخیص', key: 'finalBalanceType', align: 'center', width: 11 },
        ],
        rows: allContactsRows,
        totalsRow: {
          idx: '',
          code: '',
          name: 'جمع کل گردش اشخاص',
          phone: '',
          initialBalance: allContactsRows.reduce((s, r) => s + r.initialBalance, 0),
          totalDebit: allContactsRows.reduce((s, r) => s + r.totalDebit, 0),
          totalCredit: allContactsRows.reduce((s, r) => s + r.totalCredit, 0),
          finalBalance: '',
          finalBalanceType: '',
        },
      });

      const contactExp = buildContactStatementExport();
      if (contactExp) sheets.push(contactExp.sheet);

      sheets.push(buildBankStatementExport().sheet);
    }

    exportStructuredExcel(
      warehouseOnly ? 'گزارش-جامع-کاردکس-انبارها.xlsx' : 'گزارش-جامع-انبار-اشخاص-بانکها.xlsx',
      sheets
    );
  };

  const resetFilters = () => {
    setFromDate('');
    setToDate('');
    setSearchQuery('');
    setSelectedWarehouseId('all');
    setMovementProductId('all');
    setMovementDirection('all');
    setContactDocFilter('all');
  };

  const activeFilterCount = [
    fromDate.trim() ? 1 : 0,
    toDate.trim() ? 1 : 0,
    searchQuery.trim() ? 1 : 0,
    section === 'movements' && movementProductId !== 'all' ? 1 : 0,
    section === 'movements' && movementDirection !== 'all' ? 1 : 0,
    section === 'product_cardex' && selectedWarehouseId !== 'all' ? 1 : 0,
    section === 'contact_statement' && contactDocFilter !== 'all' ? 1 : 0,
  ].reduce((s, n) => s + n, 0);

  const hasAnyFilter =
    Boolean(fromDate.trim() || toDate.trim() || searchQuery.trim()) ||
    selectedWarehouseId !== 'all' ||
    movementProductId !== 'all' ||
    movementDirection !== 'all' ||
    contactDocFilter !== 'all';

  return (
    <div className="space-y-2.5">
      {/* Unified, Compact Cardex-First Header Bar */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] p-2 sm:p-2.5 space-y-2">
        {/* Row 1: Clean Scrollable Sub-Tabs + Desktop Export Buttons */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="inline-flex items-center p-0.5 bg-[#EFEFEA] rounded-lg gap-0.5 min-w-max">
              <button
                type="button"
                onClick={() => setSection('product_cardex')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap ${
                  section === 'product_cardex'
                    ? 'bg-white text-[#0F5C52] shadow-2xs ring-1 ring-black/5'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <Package className="w-3.5 h-3.5 shrink-0" />
                <span>کاردکس کالا</span>
              </button>

              <button
                type="button"
                onClick={() => setSection('movements')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap ${
                  section === 'movements'
                    ? 'bg-white text-[#0F5C52] shadow-2xs ring-1 ring-black/5'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">دفتر کل ورود و خروج انبارها</span>
                <span className="sm:hidden">ورود و خروج</span>
              </button>

              <button
                type="button"
                onClick={() => setSection('trace')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap ${
                  section === 'trace'
                    ? 'bg-white text-[#0F5C52] shadow-2xs ring-1 ring-black/5'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <QrCode className="w-3.5 h-3.5 shrink-0" />
                <span>رهگیری بارکد</span>
              </button>

              {!warehouseOnly && (
                <>
                  <button
                    type="button"
                    onClick={() => setSection('contact_statement')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap ${
                      section === 'contact_statement'
                        ? 'bg-white text-[#0F5C52] shadow-2xs ring-1 ring-black/5'
                        : 'text-[#5C5C57] hover:text-[#171717]'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">صورتحساب اشخاص</span>
                    <span className="sm:hidden">اشخاص</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSection('bank_statement')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap ${
                      section === 'bank_statement'
                        ? 'bg-white text-[#0F5C52] shadow-2xs ring-1 ring-black/5'
                        : 'text-[#5C5C57] hover:text-[#171717]'
                    }`}
                  >
                    <Landmark className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">بانک‌ها و صندوق</span>
                    <span className="sm:hidden">بانک</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Desktop Inline Export Actions */}
          <div className="hidden lg:flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExportCurrentExcel}
              title="خروجی اکسل فقط از همین گزارش فعال (یک شیت)"
              className="px-2.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold flex items-center gap-1 transition whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>اکسل</span>
            </button>
            <button
              type="button"
              onClick={handleExportCurrentPdf}
              disabled={isExportingPdf}
              title="دانلود مستقیم فایل نهایی PDF"
              className="px-2.5 py-1.5 bg-white hover:bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-lg text-xs font-semibold flex items-center gap-1 transition whitespace-nowrap disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isExportingPdf ? 'در حال ساخت...' : 'PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintCurrentReport}
              title="چاپ مستقیم گزارش روی پرینتر"
              className="px-2.5 py-1.5 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#D4D4CC] rounded-lg text-xs font-semibold flex items-center gap-1 transition whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-[#5C5C57]" />
              <span>چاپ</span>
            </button>
            <button
              type="button"
              onClick={handleExportMasterWorkbook}
              title="فایل اکسل چندشیتی شامل همه گزارش‌های انبار، خلاصه کالاها و کاردکس"
              className="px-2.5 py-1.5 bg-[#ECF5F3] hover:bg-[#DDF0EC] text-[#0F5C52] border border-[#C6E2DC] rounded-lg text-xs font-semibold flex items-center gap-1 transition whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>اکسل جامع</span>
            </button>
          </div>
        </div>

        {/* Row 2: Primary Selector + Collapsible Filter Trigger + Mobile Export Menu + View Switch */}
        <div className="flex items-center gap-1.5 text-xs">
          {/* Primary Entity Selector (Takes main width so user picks Product/Warehouse/Contact in 1 tap) */}
          <div className="flex-1 min-w-0">
            {section === 'product_cardex' && (
              <select
                value={activeProduct?.id || ''}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-2 text-xs font-bold text-[#171717] outline-none truncate"
              >
                {products.length === 0 ? (
                  <option value="">کالایی تعریف نشده است</option>
                ) : (
                  products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.code}) · مانده: {fmtQty(p.stockQuantity)} {p.unit}
                    </option>
                  ))
                )}
              </select>
            )}

            {section === 'movements' && (
              <select
                value={selectedWarehouseId}
                onChange={(e) => setSelectedWarehouseId(e.target.value)}
                className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-2 text-xs font-bold text-[#171717] outline-none truncate"
              >
                <option value="all">همه انبارها و زیرانبارها</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {getWarehouseFullPath(w.id, warehouses)}
                  </option>
                ))}
              </select>
            )}

            {section === 'contact_statement' && (
              <select
                value={activeContact?.id || ''}
                onChange={(e) => setSelectedContactId(e.target.value)}
                className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-2 text-xs font-bold text-[#171717] outline-none truncate"
              >
                {contacts.length === 0 ? (
                  <option value="">طرف‌حسابی ثبت نشده است</option>
                ) : (
                  contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))
                )}
              </select>
            )}

            {section === 'trace' && (
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={traceQuery}
                    onChange={(e) =>
                      setTraceQuery(
                        e.target.value
                          .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
                          .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
                      )
                    }
                    placeholder="کد ارجاع (REF-...)، بارکد QR یا شماره لات را تایپ یا اسکن کنید..."
                    className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg pr-8 pl-8 py-2 text-xs font-bold text-[#171717] outline-none"
                  />
                  {traceQuery && (
                    <button
                      type="button"
                      onClick={() => setTraceQuery('')}
                      title="پاک کردن"
                      className="p-1 text-[#8A8A82] hover:text-[#171717] absolute left-1.5 top-1/2 -translate-y-1/2 rounded-md hover:bg-[#EFEFEA] transition"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowTraceScanner(true)}
                  title="اسکن بارکد خطی یا QR با دوربین"
                  className="px-3 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shrink-0 transition"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">اسکن بارکد</span>
                </button>
              </div>
            )}

            {section === 'bank_statement' && (
              <select
                value={selectedBankId}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-2 text-xs font-bold text-[#171717] outline-none truncate"
              >
                <option value="all">همه بانک‌ها، صندوق‌ها و کارتخوان‌ها</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.code})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Mobile Card / Table View Toggle */}
          <button
            type="button"
            onClick={() => setMobileViewMode((v) => (v === 'cards' ? 'table' : 'cards'))}
            title={mobileViewMode === 'cards' ? 'تغییر به نمای جدول کامل' : 'تغییر به نمای کارتی خوانا'}
            className="md:hidden px-2.5 py-2 rounded-lg border border-[#D4D4CC] bg-[#FBFBF9] text-[#5C5C57] hover:text-[#171717] flex items-center gap-1 shrink-0 font-semibold"
          >
            {mobileViewMode === 'cards' ? (
              <Table2 className="w-3.5 h-3.5 text-[#0F5C52]" />
            ) : (
              <LayoutList className="w-3.5 h-3.5 text-[#0F5C52]" />
            )}
          </button>

          {/* Collapsible Filter Toggle */}
          <button
            type="button"
            onClick={() => {
              setShowFilters((v) => !v);
              setShowExportMenu(false);
            }}
            className={`px-2.5 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition shrink-0 ${
              showFilters || activeFilterCount > 0
                ? 'bg-[#ECF5F3] border-[#0F5C52]/40 text-[#0F5C52]'
                : 'bg-[#FBFBF9] border-[#D4D4CC] text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">فیلترها</span>
            {activeFilterCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-[#0F5C52] text-white text-[10px] font-mono font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>

          {/* Compact Export Dropdown on Mobile/Tablet (< lg) */}
          <div className="relative lg:hidden shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowExportMenu((v) => !v);
                setShowFilters(false);
              }}
              className="px-2.5 py-2 rounded-lg bg-[#0F5C52] hover:bg-[#0B463E] text-white text-xs font-semibold flex items-center gap-1 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">خروجی</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {showExportMenu && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setShowExportMenu(false)}
                />
                <div className="absolute left-0 top-full mt-1.5 z-30 w-44 bg-white rounded-xl border border-[#E5E5DF] shadow-xl p-1.5 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      handleExportCurrentExcel();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-[#ECF5F3] text-right text-xs font-semibold text-[#171717] flex items-center gap-2"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F5C52]" />
                    <span>خروجی اکسل (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      void handleExportCurrentPdf();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-[#ECF5F3] text-right text-xs font-semibold text-[#171717] flex items-center gap-2"
                  >
                    <Download className="w-3.5 h-3.5 text-[#0F5C52]" />
                    <span>دانلود فایل PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      handlePrintCurrentReport();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-[#F7F7F5] text-right text-xs font-semibold text-[#171717] flex items-center gap-2"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#5C5C57]" />
                    <span>چاپ گزارش</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      handleExportMasterWorkbook();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-[#ECF5F3] text-right text-xs font-semibold text-[#0F5C52] flex items-center gap-2 border-t border-[#EFEFEA] pt-2"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>اکسل جامع همه شیت‌ها</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Advanced Filters Drawer (Hidden by default so Cardex is immediately visible!) */}
        {showFilters && (
          <div className="pt-2.5 border-t border-[#EFEFEA] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
            {section === 'product_cardex' && (
              <div>
                <label className="block text-[10px] font-semibold text-[#5C5C57] mb-1">
                  فیلتر انبار / زیرانبار
                </label>
                <select
                  value={selectedWarehouseId}
                  onChange={(e) => setSelectedWarehouseId(e.target.value)}
                  className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                >
                  <option value="all">همه انبارها و زیرانبارها</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {getWarehouseFullPath(w.id, warehouses)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {section === 'movements' && (
              <>
                <div>
                  <label className="block text-[10px] font-semibold text-[#5C5C57] mb-1">
                    کالا
                  </label>
                  <select
                    value={movementProductId}
                    onChange={(e) => setMovementProductId(e.target.value)}
                    className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                  >
                    <option value="all">همه کالاها</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#5C5C57] mb-1">
                    نوع حرکت
                  </label>
                  <select
                    value={movementDirection}
                    onChange={(e) => setMovementDirection(e.target.value as 'all' | 'in' | 'out')}
                    className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                  >
                    <option value="all">ورود و خروج</option>
                    <option value="in">فقط ورود (وارده)</option>
                    <option value="out">فقط خروج (صادره)</option>
                  </select>
                </div>
              </>
            )}

            {section === 'contact_statement' && (
              <div>
                <label className="block text-[10px] font-semibold text-[#5C5C57] mb-1">
                  نوع اسناد
                </label>
                <select
                  value={contactDocFilter}
                  onChange={(e) =>
                    setContactDocFilter(
                      e.target.value as 'all' | 'invoices' | 'receipts_payments' | 'cheques'
                    )
                  }
                  className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs outline-none"
                >
                  <option value="all">همه ردیف‌ها</option>
                  <option value="invoices">فقط فاکتورها و مرجوعی</option>
                  <option value="receipts_payments">فقط دریافت و پرداخت</option>
                  <option value="cheques">فقط چک‌ها</option>
                </select>
              </div>
            )}

            {/* Clean Labeled Date Range (Zero Text Clipping on Mobile) */}
            <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-2">
              <div>
                <label className="block text-[10px] font-semibold text-[#5C5C57] mb-1">
                  از تاریخ
                </label>
                <ShamsiDateInput
                  value={fromDate}
                  onChange={setFromDate}
                  placeholder="1404/01/01"
                  className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2 py-1.5 text-xs font-mono outline-none text-center"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#5C5C57] mb-1">
                  تا تاریخ
                </label>
                <ShamsiDateInput
                  value={toDate}
                  onChange={setToDate}
                  placeholder="1404/12/29"
                  className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2 py-1.5 text-xs font-mono outline-none text-center"
                />
              </div>
            </div>

            {/* Search + Reset */}
            <div className="flex items-end gap-1.5 sm:col-span-2 lg:col-span-2">
              <div className="flex-1">
                <label className="block text-[10px] font-semibold text-[#5C5C57] mb-1">
                  جستجو در شرح، QR یا شماره سند
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="کد QR، طرف‌حساب، شماره رسید..."
                    className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg pr-8 pl-2.5 py-1.5 text-xs outline-none"
                  />
                </div>
              </div>
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  title="پاک کردن فیلترها"
                  className="px-2.5 py-1.5 bg-[#F2F2EE] hover:bg-[#E5E5DF] text-[#5C5C57] rounded-lg text-xs font-semibold flex items-center gap-1 transition shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>پاک‌سازی</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ===================================================================
          SECTION 1 (DEFAULT PRIORITY): PURE PHYSICAL WAREHOUSE ITEM CARDEX
      =================================================================== */}
      {section === 'product_cardex' && activeProduct && productCardex && (
        <div className="space-y-2.5">
          {/* Ultra-Compact Single-Strip Cardex Summary */}
          <div className="grid grid-cols-4 bg-white rounded-xl border border-[#E5E5DF] divide-x divide-x-reverse divide-[#EFEFEA] text-center sm:text-right">
            <div className="px-2 sm:px-3.5 py-2">
              <div className="text-[10px] sm:text-[11px] text-[#5C5C57] truncate">اول دوره</div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                {fmtQty(productCardex.initialStock)}
              </div>
            </div>
            <div className="px-2 sm:px-3.5 py-2">
              <div className="text-[10px] sm:text-[11px] text-[#5C5C57] truncate">وارده</div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                +{fmtQty(productCardex.totalInQty)}
              </div>
            </div>
            <div className="px-2 sm:px-3.5 py-2">
              <div className="text-[10px] sm:text-[11px] text-[#5C5C57] truncate">صادره</div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#B91C1C] mt-0.5">
                -{fmtQty(productCardex.totalOutQty)}
              </div>
            </div>
            <div className="px-2 sm:px-3.5 py-2 bg-[#ECF5F3]/50">
              <div className="text-[10px] sm:text-[11px] text-[#0F5C52] font-semibold truncate">
                مانده ({activeProduct.unit})
              </div>
              <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-[#0F5C52] mt-0.5">
                {fmtQty(productCardex.currentBalance)}
                {productCardex.inStockLabelsCount > 0 && (
                  <span className="hidden sm:inline text-[10px] font-sans font-semibold text-[#5C5C57] mr-1">
                    ({productCardex.inStockLabelsCount} لیبل)
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Mobile Readable Cardex List (Native Touch Experience) */}
          {mobileViewMode === 'cards' && (
            <div className="md:hidden space-y-2">
              {productCardex.rows.length === 0 ? (
                <div className="bg-white rounded-xl border border-[#E5E5DF] p-8 text-center text-xs text-[#8A8A82]">
                  هیچ تاریخچه ورود یا خروجی برای این کالا در انبار انتخابی ثبت نشده است.
                </div>
              ) : (
                productCardex.rows.map((row, idx) => (
                  <div
                    key={row.id || idx}
                    className="bg-white rounded-xl border border-[#E5E5DF] p-3 space-y-2 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] font-mono text-[#8A8A82]">#{idx + 1}</span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold truncate ${getCardexBadgeStyle(
                            row.kind
                          )}`}
                        >
                          {row.movementLabel}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-[#5C5C57] shrink-0">
                        {row.date}
                      </span>
                    </div>

                    <div className="flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold text-[#171717] leading-snug">
                          {row.counterparty}
                        </div>
                        <div className="text-[11px] text-[#5C5C57] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {row.referenceCode && (
                            <span className="px-1.5 py-0.5 rounded bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] font-mono text-[10px] font-bold" dir="ltr">
                              {row.referenceCode}
                            </span>
                          )}
                          <span className="font-mono font-semibold text-[#0F5C52]" dir="ltr">
                            {row.documentRef}
                          </span>
                          <span>• {row.warehousePath}</span>
                          {row.packageSummary && <span>• {row.packageSummary}</span>}
                        </div>
                        {row.notes && (
                          <div className="text-[11px] text-[#8A8A82]">{row.notes}</div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#EFEFEA] text-xs">
                      <div className="flex items-center gap-2">
                        {row.inQty > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-[#ECF5F3] text-[#15803D] font-mono font-bold tabular-nums">
                            ورود +{fmtQty(row.inQty)}
                          </span>
                        )}
                        {row.outQty > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#B91C1C] font-mono font-bold tabular-nums">
                            خروج -{fmtQty(row.outQty)}
                          </span>
                        )}
                      </div>
                      <div className="text-left">
                        <span className="text-[10px] text-[#8A8A82] ml-1">مانده:</span>
                        <span className="font-mono font-black text-sm text-[#0F5C52] tabular-nums">
                          {fmtQty(row.runningBalance)}
                        </span>{' '}
                        <span className="text-[10px] text-[#5C5C57]">{activeProduct.unit}</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Desktop Full Table (and Mobile Zoomable Table when toggled) */}
          <div
            className={`bg-white rounded-xl border border-[#E5E5DF] overflow-hidden ${
              mobileViewMode === 'cards' ? 'hidden md:block' : 'block'
            }`}
          >
            <PinchZoomReportWrapper contentMinWidth={860}>
              <table className="w-full text-right text-xs">
                <thead className="bg-[#FBFBF9] border-b border-[#E5E5DF] text-[#5C5C57] font-semibold">
                  <tr>
                    <th className="py-2 px-2 text-center w-9">#</th>
                    <th className="py-2 px-2.5 font-mono w-24">تاریخ</th>
                    <th className="py-2 px-2.5 w-44">نوع حرکت انبار</th>
                    <th className="py-2 px-2.5 font-mono">شماره رسید / حواله / QR</th>
                    <th className="py-2 px-2 text-center font-mono">کد ارجاع</th>
                    <th className="py-2 px-2.5">انبار / زیرانبار</th>
                    <th className="py-2 px-2 text-center">بسته‌بندی</th>
                    <th className="py-2 px-2.5">طرف‌حساب / مسیر انتقال</th>
                    <th className="py-2 px-2.5 text-left w-24">وارده ({activeProduct.unit})</th>
                    <th className="py-2 px-2.5 text-left w-24">صادره ({activeProduct.unit})</th>
                    <th className="py-2 px-2.5 text-left w-28 bg-[#F4F4F0]">مانده لحظه‌ای انبار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {productCardex.rows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-10 text-center text-[#8A8A82]">
                        هیچ تاریخچه ورود یا خروجی برای این کالا در انبار انتخابی ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    productCardex.rows.map((row, idx) => (
                      <tr key={row.id || idx} className="hover:bg-[#FBFBF9] transition">
                        <td className="py-2 px-2 text-center font-mono text-[#8A8A82]">{idx + 1}</td>
                        <td className="py-2 px-2.5 font-mono text-[#5C5C57] whitespace-nowrap">{row.date}</td>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${getCardexBadgeStyle(
                              row.kind
                            )}`}
                          >
                            {row.movementLabel}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 font-mono text-[11px] font-semibold text-[#0F5C52] whitespace-nowrap">
                          {row.documentRef}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-[11px] font-bold text-[#0B463E] whitespace-nowrap" dir="ltr">
                          {row.referenceCode ? (
                            <button
                              type="button"
                              onClick={() => {
                                setTraceQuery(row.referenceCode || '');
                                setSection('trace');
                              }}
                              title="رهگیری کامل این کد ارجاع"
                              className="px-1.5 py-0.5 rounded bg-[#ECF5F3] border border-[#C6E2DC] hover:bg-[#DDF0EC] transition"
                            >
                              {row.referenceCode}
                            </button>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td
                          className="py-2 px-2.5 text-[#3F3F3B] max-w-[170px] truncate"
                          title={row.warehousePath}
                        >
                          {row.warehousePath}
                        </td>
                        <td className="py-2 px-2 text-center text-[11px] text-[#5C5C57] whitespace-nowrap">
                          {row.packageSummary}
                        </td>
                        <td className="py-2 px-2.5">
                          <div className="font-medium text-[#171717]">{row.counterparty}</div>
                          {row.notes && (
                            <div className="text-[10px] text-[#8A8A82] mt-0.5">{row.notes}</div>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#15803D]">
                          {row.inQty > 0 ? `+${fmtQty(row.inQty)}` : '-'}
                        </td>
                        <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#B91C1C]">
                          {row.outQty > 0 ? `-${fmtQty(row.outQty)}` : '-'}
                        </td>
                        <td className="py-2 px-2.5 text-left font-mono tabular-nums font-bold text-[#0F5C52] bg-[#FBFBF9]">
                          {fmtQty(row.runningBalance)}{' '}
                          <span className="text-[10px] font-sans font-normal text-[#8A8A82]">
                            {activeProduct.unit}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {productCardex.rows.length > 0 && (
                  <tfoot className="bg-[#F2F2EE] border-t-2 border-[#D4D4CC] font-bold text-[#171717]">
                    <tr>
                      <td colSpan={8} className="py-2.5 px-3">
                        جمع کل گردش فیزیکی کاردکس انبار (شامل موجودی اول دوره):
                      </td>
                      <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#15803D]">
                        +{fmtQty(productCardex.initialStock + productCardex.totalInQty)}
                      </td>
                      <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#B91C1C]">
                        -{fmtQty(productCardex.totalOutQty)}
                      </td>
                      <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#0F5C52]">
                        {fmtQty(productCardex.currentBalance)} {activeProduct.unit}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </PinchZoomReportWrapper>
          </div>
        </div>
      )}

      {/* ===================================================================
          SECTION 2: WAREHOUSE IN/OUT MOVEMENTS LEDGER
      =================================================================== */}
      {section === 'movements' && (
        <div className="space-y-2.5">
          {/* Ultra-Compact 4-Cell Summary Strip */}
          <div className="grid grid-cols-4 bg-white rounded-xl border border-[#E5E5DF] divide-x divide-x-reverse divide-[#EFEFEA] text-center sm:text-right">
            <div className="px-2 sm:px-3.5 py-2">
              <div className="text-[10px] sm:text-[11px] text-[#5C5C57] truncate">ردیف‌ها</div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                {warehouseMovements.rows.length}
                <span className="hidden sm:inline text-[10px] font-normal text-[#8A8A82] mr-1">
                  ({warehouseMovements.inCount}↑ / {warehouseMovements.outCount}↓)
                </span>
              </div>
            </div>
            <div className="px-2 sm:px-3.5 py-2">
              <div className="text-[10px] sm:text-[11px] text-[#5C5C57] truncate">جمع وارده</div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                +{fmtQty(warehouseMovements.totalInQty)}
              </div>
            </div>
            <div className="px-2 sm:px-3.5 py-2">
              <div className="text-[10px] sm:text-[11px] text-[#5C5C57] truncate">جمع صادره</div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#B91C1C] mt-0.5">
                -{fmtQty(warehouseMovements.totalOutQty)}
              </div>
            </div>
            <div className="px-2 sm:px-3.5 py-2 bg-[#ECF5F3]/50">
              <div className="text-[10px] sm:text-[11px] text-[#0F5C52] font-semibold truncate">مانده</div>
              <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-[#0F5C52] mt-0.5">
                {fmtQty(warehouseMovements.netBalance)}
              </div>
            </div>
          </div>

          {/* Mobile Readable Movement Cards */}
          {mobileViewMode === 'cards' && (
            <div className="md:hidden space-y-2">
              {warehouseMovements.rows.length === 0 ? (
                <div className="bg-white rounded-xl border border-[#E5E5DF] p-8 text-center text-xs text-[#8A8A82]">
                  هیچ تراکنش ورود یا خروج انبار با فیلترهای انتخابی یافت نشد.
                </div>
              ) : (
                warehouseMovements.rows.map((r, idx) => (
                  <div
                    key={r.id}
                    className="bg-white rounded-xl border border-[#E5E5DF] p-3 space-y-2 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono text-[#8A8A82] ml-1.5">#{idx + 1}</span>
                        <span className="text-xs font-bold text-[#171717]">{r.productTitle}</span>
                        <span className="text-[10px] font-mono text-[#8A8A82] mr-1">
                          ({r.productCode})
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-[#5C5C57] shrink-0">{r.date}</span>
                    </div>

                    <div className="text-[11px] text-[#5C5C57] space-y-0.5">
                      <div className="font-semibold text-[#3F3F3B]">
                        {r.documentType} — {r.contactName}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono font-semibold text-[#0F5C52]" dir="ltr">
                          {r.qrOrRef}
                        </span>
                        <span>• {r.warehousePath}</span>
                        <span>
                          • {r.colorName !== '-' ? `${r.colorName} · ` : ''}
                          {r.packageLabel}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#EFEFEA] text-xs">
                      <div className="flex items-center gap-2">
                        {r.inQty > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-[#ECF5F3] text-[#15803D] font-mono font-bold tabular-nums">
                            +{fmtQty(r.inQty)}
                          </span>
                        )}
                        {r.outQty > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#B91C1C] font-mono font-bold tabular-nums">
                            -{fmtQty(r.outQty)}
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] text-[#8A8A82] ml-1">مانده:</span>
                        <span className="font-mono font-black text-sm text-[#0F5C52] tabular-nums">
                          {fmtQty(r.runningBalance)}
                        </span>{' '}
                        <span className="text-[10px] text-[#5C5C57]">{r.unit}</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Desktop Table */}
          <div
            className={`bg-white rounded-xl border border-[#E5E5DF] overflow-hidden ${
              mobileViewMode === 'cards' ? 'hidden md:block' : 'block'
            }`}
          >
            <PinchZoomReportWrapper contentMinWidth={820}>
              <table className="w-full text-right text-xs">
                <thead className="bg-[#FBFBF9] border-b border-[#E5E5DF] text-[#5C5C57] font-semibold">
                  <tr>
                    <th className="py-2 px-2 text-center w-9">#</th>
                    <th className="py-2 px-2.5 font-mono w-24">تاریخ</th>
                    <th className="py-2 px-2.5">انبار / زیرانبار</th>
                    <th className="py-2 px-2.5">کالا</th>
                    <th className="py-2 px-2 text-center">رنگ / بسته</th>
                    <th className="py-2 px-2.5 font-mono">کد QR / مرجع</th>
                    <th className="py-2 px-2.5">شرح عملیات و طرف‌حساب</th>
                    <th className="py-2 px-2.5 text-left w-24">ورود</th>
                    <th className="py-2 px-2.5 text-left w-24">خروج</th>
                    <th className="py-2 px-2.5 text-left w-28 bg-[#F4F4F0]">مانده خط به خط</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {warehouseMovements.rows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-[#8A8A82]">
                        هیچ تراکنش ورود یا خروج انبار با فیلترهای انتخابی یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    warehouseMovements.rows.map((r, idx) => (
                      <tr key={r.id} className="hover:bg-[#FBFBF9] transition">
                        <td className="py-2 px-2 text-center font-mono text-[#8A8A82]">{idx + 1}</td>
                        <td className="py-2 px-2.5 font-mono text-[#5C5C57] whitespace-nowrap">{r.date}</td>
                        <td className="py-2 px-2.5 text-[#3F3F3B] max-w-[170px] truncate" title={r.warehousePath}>
                          {r.warehousePath}
                        </td>
                        <td className="py-2 px-2.5 font-semibold text-[#171717]">
                          <div>{r.productTitle}</div>
                          <div className="text-[10px] font-mono text-[#8A8A82]">{r.productCode}</div>
                        </td>
                        <td className="py-2 px-2 text-center text-[11px] text-[#5C5C57] whitespace-nowrap">
                          {r.colorName !== '-' ? `${r.colorName} · ` : ''}
                          {r.packageLabel}
                        </td>
                        <td className="py-2 px-2.5 font-mono text-[11px] text-[#0F5C52] whitespace-nowrap">
                          <div>{r.qrOrRef}</div>
                          {r.referenceCode && (
                            <button
                              type="button"
                              onClick={() => {
                                setTraceQuery(r.referenceCode || '');
                                setSection('trace');
                              }}
                              className="text-[10px] font-bold text-[#0B463E] bg-[#ECF5F3] border border-[#C6E2DC] rounded px-1 py-0.2 mt-0.5 inline-block hover:bg-[#DDF0EC]"
                              dir="ltr"
                            >
                              {r.referenceCode}
                            </button>
                          )}
                        </td>
                        <td className="py-2 px-2.5">
                          <div className="font-medium text-[#171717]">{r.documentType}</div>
                          <div className="text-[11px] text-[#5C5C57]">
                            {r.contactName}
                            {r.notes ? ` — ${r.notes}` : ''}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#15803D]">
                          {r.inQty > 0 ? `+${fmtQty(r.inQty)}` : '-'}
                        </td>
                        <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#B91C1C]">
                          {r.outQty > 0 ? `-${fmtQty(r.outQty)}` : '-'}
                        </td>
                        <td className="py-2 px-2.5 text-left font-mono tabular-nums font-bold text-[#171717] bg-[#FBFBF9]">
                          {fmtQty(r.runningBalance)}{' '}
                          <span className="text-[10px] font-sans font-normal text-[#8A8A82]">{r.unit}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {warehouseMovements.rows.length > 0 && (
                  <tfoot className="bg-[#F2F2EE] border-t-2 border-[#D4D4CC] font-bold text-[#171717]">
                    <tr>
                      <td colSpan={7} className="py-2.5 px-3">
                        جمع کل ورود و خروج در محدوده انتخابی:
                      </td>
                      <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#15803D]">
                        +{fmtQty(warehouseMovements.totalInQty)}
                      </td>
                      <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#B91C1C]">
                        -{fmtQty(warehouseMovements.totalOutQty)}
                      </td>
                      <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#0F5C52]">
                        {fmtQty(warehouseMovements.netBalance)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </PinchZoomReportWrapper>
          </div>
        </div>
      )}

      {/* ===================================================================
          SECTION 3: CONTACT / CUSTOMER STATEMENT
      =================================================================== */}
      {section === 'contact_statement' && activeContact && contactCardex && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 lg:grid-cols-4 bg-white rounded-xl border border-[#E5E5DF] divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#EFEFEA]">
            <div className="px-3 py-2">
              <div className="text-[10px] text-[#5C5C57]">اول دوره</div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                {formatCurrency(contactCardex.initialBalance, settings.currency)}
              </div>
            </div>
            <div className="px-3 py-2">
              <div className="text-[10px] text-[#5C5C57]">جمع بدهکار</div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#B91C1C] mt-0.5">
                {formatCurrency(contactCardex.totalDebit, settings.currency)}
              </div>
            </div>
            <div className="px-3 py-2">
              <div className="text-[10px] text-[#5C5C57]">جمع بستانکار</div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                {formatCurrency(contactCardex.totalCredit, settings.currency)}
              </div>
            </div>
            <div className="px-3 py-2 bg-[#ECF5F3]/50">
              <div className="text-[10px] text-[#0F5C52] font-semibold">
                مانده نهایی ({contactCardex.finalBalanceType})
              </div>
              <div
                className={`text-xs sm:text-sm font-black font-mono tabular-nums mt-0.5 ${
                  contactCardex.finalBalanceType === 'بدهکار'
                    ? 'text-[#B91C1C]'
                    : contactCardex.finalBalanceType === 'بستانکار'
                    ? 'text-[#15803D]'
                    : 'text-[#0F5C52]'
                }`}
              >
                {formatCurrency(contactCardex.finalBalance, settings.currency)}
              </div>
            </div>
          </div>

          {/* Mobile Readable Statement Cards */}
          {mobileViewMode === 'cards' && (
            <div className="md:hidden space-y-2">
              {contactCardex.filteredRows.length === 0 ? (
                <div className="bg-white rounded-xl border border-[#E5E5DF] p-8 text-center text-xs text-[#8A8A82]">
                  ردیف گردش مالی برای این شخص در فیلتر فعلی یافت نشد.
                </div>
              ) : (
                contactCardex.filteredRows.map((row, idx) => (
                  <div
                    key={row.id || idx}
                    className="bg-white rounded-xl border border-[#E5E5DF] p-3 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#171717]">
                        {row.documentType} <span className="font-mono text-[#0F5C52]">#{row.documentNumber}</span>
                      </span>
                      <span className="text-[11px] font-mono text-[#5C5C57]">{row.date}</span>
                    </div>
                    <div className="text-[#3F3F3B] leading-snug">{row.description}</div>
                    {row.accountOrBank && (
                      <div className="text-[11px] text-[#0F5C52]">{row.accountOrBank}</div>
                    )}
                    <div className="flex items-center justify-between pt-1.5 border-t border-[#EFEFEA]">
                      <div className="flex items-center gap-2 font-mono font-bold">
                        {row.debit > 0 && (
                          <span className="text-[#B91C1C]">بد: {row.debit.toLocaleString()}</span>
                        )}
                        {row.credit > 0 && (
                          <span className="text-[#15803D]">بس: {row.credit.toLocaleString()}</span>
                        )}
                      </div>
                      <div className="font-mono font-black text-[#171717]">
                        {row.balance.toLocaleString()}{' '}
                        <span className="text-[10px] font-sans font-normal text-[#5C5C57]">
                          ({row.balanceType})
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Desktop Table */}
          <div
            className={`bg-white rounded-xl border border-[#E5E5DF] overflow-hidden ${
              mobileViewMode === 'cards' ? 'hidden md:block' : 'block'
            }`}
          >
            <PinchZoomReportWrapper contentMinWidth={820}>
              <table className="w-full text-right text-xs">
                <thead className="bg-[#FBFBF9] border-b border-[#E5E5DF] text-[#5C5C57] font-semibold">
                  <tr>
                    <th className="py-2 px-2 text-center w-9">#</th>
                    <th className="py-2 px-2.5 font-mono w-24">تاریخ</th>
                    <th className="py-2 px-2.5 w-28">نوع عملیات</th>
                    <th className="py-2 px-2.5 font-mono w-20">مدرک</th>
                    <th className="py-2 px-2.5">بانک / صندوق / مرجع</th>
                    <th className="py-2 px-2.5">شرح کامل تراکنش</th>
                    <th className="py-2 px-2.5 text-left w-32">بدهکار ({settings.currency})</th>
                    <th className="py-2 px-2.5 text-left w-32">بستانکار ({settings.currency})</th>
                    <th className="py-2 px-2.5 text-left w-40 bg-[#F4F4F0]">مانده خط به خط</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {contactCardex.filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-[#8A8A82]">
                        ردیف گردش مالی برای این شخص در فیلتر فعلی یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    contactCardex.filteredRows.map((row, idx) => (
                      <tr key={row.id || idx} className="hover:bg-[#FBFBF9] transition">
                        <td className="py-2 px-2 text-center font-mono text-[#8A8A82]">{idx + 1}</td>
                        <td className="py-2 px-2.5 font-mono text-[#5C5C57] whitespace-nowrap">{row.date}</td>
                        <td className="py-2 px-2.5 text-[11px] font-semibold text-[#3F3F3B] whitespace-nowrap">
                          {row.documentType}
                        </td>
                        <td className="py-2 px-2.5 font-mono font-semibold text-[#171717]">
                          {row.documentNumber}
                        </td>
                        <td className="py-2 px-2.5 text-[11px] text-[#0F5C52]">
                          {row.accountOrBank || '-'}
                          {row.referenceCode && (
                            <span className="font-mono text-[#8A8A82] mr-1">({row.referenceCode})</span>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-[#171717]">{row.description}</td>
                        <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#B91C1C]">
                          {row.debit > 0 ? row.debit.toLocaleString() : '-'}
                        </td>
                        <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#15803D]">
                          {row.credit > 0 ? row.credit.toLocaleString() : '-'}
                        </td>
                        <td className="py-2 px-2.5 text-left font-mono tabular-nums font-bold bg-[#FBFBF9] whitespace-nowrap">
                          <span
                            className={
                              row.balanceType === 'بدهکار'
                                ? 'text-[#B91C1C]'
                                : row.balanceType === 'بستانکار'
                                ? 'text-[#15803D]'
                                : 'text-[#0F5C52]'
                            }
                          >
                            {row.balance.toLocaleString()}
                          </span>{' '}
                          <span className="text-[10px] font-sans font-normal text-[#5C5C57]">
                            ({row.balanceType})
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-[#F2F2EE] border-t-2 border-[#D4D4CC] font-bold text-[#171717]">
                  <tr>
                    <td colSpan={6} className="py-2.5 px-3">
                      جمع کل گردش و مانده نهایی:
                    </td>
                    <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#B91C1C]">
                      {contactCardex.totalDebit.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#15803D]">
                      {contactCardex.totalCredit.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#0F5C52]">
                      {contactCardex.finalBalance.toLocaleString()} ({contactCardex.finalBalanceType})
                    </td>
                  </tr>
                </tfoot>
              </table>
            </PinchZoomReportWrapper>
          </div>
        </div>
      )}

      {/* ===================================================================
          SECTION 4: BANK / CASH / POS STATEMENTS
      =================================================================== */}
      {section === 'bank_statement' && (
        <div className="space-y-2.5">
          {activeBank && bankCardex ? (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 bg-white rounded-xl border border-[#E5E5DF] divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#EFEFEA]">
                <div className="px-3 py-2">
                  <div className="text-[10px] text-[#5C5C57]">اول دوره</div>
                  <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                    {formatCurrency(bankCardex.initialBalance, settings.currency)}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[10px] text-[#5C5C57]">واریزی طی دوره</div>
                  <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                    +{formatCurrency(bankCardex.periodInflow, settings.currency)}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[10px] text-[#5C5C57]">برداشت طی دوره</div>
                  <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#B91C1C] mt-0.5">
                    -{formatCurrency(bankCardex.totalOutflow, settings.currency)}
                  </div>
                </div>
                <div className="px-3 py-2 bg-[#ECF5F3]/50">
                  <div className="text-[10px] text-[#0F5C52] font-semibold">موجودی فعلی</div>
                  <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-[#0F5C52] mt-0.5">
                    {formatCurrency(bankCardex.currentBalance, settings.currency)}
                  </div>
                </div>
              </div>

              {/* Mobile Bank Statement Cards */}
              {mobileViewMode === 'cards' && (
                <div className="md:hidden space-y-2">
                  {bankCardex.filteredRows.length === 0 ? (
                    <div className="bg-white rounded-xl border border-[#E5E5DF] p-8 text-center text-xs text-[#8A8A82]">
                      گردشی برای این حساب بانکی در فیلتر فعلی یافت نشد.
                    </div>
                  ) : (
                    bankCardex.filteredRows.map((row, idx) => (
                      <div
                        key={row.id || idx}
                        className="bg-white rounded-xl border border-[#E5E5DF] p-3 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#171717]">{row.documentType}</span>
                          <span className="text-[11px] font-mono text-[#5C5C57]">{row.date}</span>
                        </div>
                        <div className="text-[#3F3F3B]">{row.description}</div>
                        <div className="flex items-center justify-between pt-1.5 border-t border-[#EFEFEA]">
                          <div className="font-mono font-bold">
                            {row.inflow > 0 && (
                              <span className="text-[#15803D]">+{row.inflow.toLocaleString()}</span>
                            )}
                            {row.outflow > 0 && (
                              <span className="text-[#B91C1C]">-{row.outflow.toLocaleString()}</span>
                            )}
                          </div>
                          <div className="font-mono font-black text-[#0F5C52]">
                            مانده: {row.balance.toLocaleString()}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              <div
                className={`bg-white rounded-xl border border-[#E5E5DF] overflow-hidden ${
                  mobileViewMode === 'cards' ? 'hidden md:block' : 'block'
                }`}
              >
                <PinchZoomReportWrapper contentMinWidth={800}>
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#FBFBF9] border-b border-[#E5E5DF] text-[#5C5C57] font-semibold">
                      <tr>
                        <th className="py-2 px-2 text-center w-9">#</th>
                        <th className="py-2 px-2.5 font-mono w-24">تاریخ</th>
                        <th className="py-2 px-2.5 w-32">نوع عملیات</th>
                        <th className="py-2 px-2.5 font-mono w-24">مدرک / ارجاع</th>
                        <th className="py-2 px-2.5">طرف‌حساب</th>
                        <th className="py-2 px-2.5">شرح واریز / برداشت</th>
                        <th className="py-2 px-2.5 text-left w-32">واریز ({settings.currency})</th>
                        <th className="py-2 px-2.5 text-left w-32">برداشت ({settings.currency})</th>
                        <th className="py-2 px-2.5 text-left w-36 bg-[#F4F4F0]">مانده خط به خط</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEFEA]">
                      {bankCardex.filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-[#8A8A82]">
                            گردشی برای این حساب بانکی در فیلتر فعلی یافت نشد.
                          </td>
                        </tr>
                      ) : (
                        bankCardex.filteredRows.map((row, idx) => (
                          <tr key={row.id || idx} className="hover:bg-[#FBFBF9] transition">
                            <td className="py-2 px-2 text-center font-mono text-[#8A8A82]">{idx + 1}</td>
                            <td className="py-2 px-2.5 font-mono text-[#5C5C57] whitespace-nowrap">{row.date}</td>
                            <td className="py-2 px-2.5 text-[11px] font-semibold text-[#3F3F3B] whitespace-nowrap">
                              {row.documentType}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[#171717]">
                              {row.documentNumber}
                              {row.trackingCode ? (
                                <div className="text-[10px] text-[#8A8A82]">کد: {row.trackingCode}</div>
                              ) : null}
                            </td>
                            <td className="py-2 px-2.5 text-[#3F3F3B]">{row.contactName || '-'}</td>
                            <td className="py-2 px-2.5 text-[#171717]">{row.description}</td>
                            <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#15803D]">
                              {row.inflow > 0 ? `+${row.inflow.toLocaleString()}` : '-'}
                            </td>
                            <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#B91C1C]">
                              {row.outflow > 0 ? `-${row.outflow.toLocaleString()}` : '-'}
                            </td>
                            <td className="py-2 px-2.5 text-left font-mono tabular-nums font-bold text-[#171717] bg-[#FBFBF9]">
                              {row.balance.toLocaleString()}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot className="bg-[#F2F2EE] border-t-2 border-[#D4D4CC] font-bold text-[#171717]">
                      <tr>
                        <td colSpan={6} className="py-2.5 px-3">
                          جمع کل گردش (شامل موجودی اول دوره):
                        </td>
                        <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#15803D]">
                          {bankCardex.totalInflow.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#B91C1C]">
                          {bankCardex.totalOutflow.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#0F5C52]">
                          {bankCardex.currentBalance.toLocaleString()}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </PinchZoomReportWrapper>
              </div>
            </>
          ) : (
            /* All Banks Summary */
            <>
              {mobileViewMode === 'cards' && (
                <div className="md:hidden space-y-2">
                  {allBanksSummary.map((b) => (
                    <div
                      key={b.bank.id}
                      onClick={() => setSelectedBankId(b.bank.id)}
                      className="bg-white rounded-xl border border-[#E5E5DF] p-3 space-y-1.5 text-xs cursor-pointer active:bg-[#FBFBF9]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#171717]">{b.bank.title}</span>
                        <span className="font-mono font-black text-[#0F5C52]">
                          {b.currentBalance.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#5C5C57]">
                        <span className="text-[#15803D] font-mono">+{b.periodInflow.toLocaleString()}</span>
                        <span className="text-[#B91C1C] font-mono">-{b.totalOutflow.toLocaleString()}</span>
                        <span className="text-[#0F5C52] font-semibold">مشاهده گردش ←</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div
                className={`bg-white rounded-xl border border-[#E5E5DF] overflow-hidden ${
                  mobileViewMode === 'cards' ? 'hidden md:block' : 'block'
                }`}
              >
                <PinchZoomReportWrapper contentMinWidth={800}>
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#FBFBF9] border-b border-[#E5E5DF] text-[#5C5C57] font-semibold">
                      <tr>
                        <th className="py-2 px-2 text-center w-9">#</th>
                        <th className="py-2 px-2.5 font-mono w-20">کد</th>
                        <th className="py-2 px-2.5">عنوان بانک / صندوق / کارتخوان</th>
                        <th className="py-2 px-2.5 text-center w-24">نوع</th>
                        <th className="py-2 px-2.5 text-left">موجودی اول دوره</th>
                        <th className="py-2 px-2.5 text-left">واریزی طی دوره</th>
                        <th className="py-2 px-2.5 text-left">برداشت طی دوره</th>
                        <th className="py-2 px-2.5 text-left bg-[#F4F4F0]">موجودی فعلی ({settings.currency})</th>
                        <th className="py-2 px-2.5 text-center w-24">ریز گردش</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEFEA]">
                      {allBanksSummary.map((b, idx) => (
                        <tr key={b.bank.id} className="hover:bg-[#FBFBF9] transition">
                          <td className="py-2 px-2 text-center font-mono text-[#8A8A82]">{idx + 1}</td>
                          <td className="py-2 px-2.5 font-mono text-[#5C5C57]">{b.bank.code}</td>
                          <td className="py-2 px-2.5 font-semibold text-[#171717]">{b.bank.title}</td>
                          <td className="py-2 px-2.5 text-center text-[11px] text-[#5C5C57]">
                            {b.bank.type === 'bank' ? 'بانک' : b.bank.type === 'cash' ? 'صندوق' : 'کارتخوان'}
                          </td>
                          <td className="py-2 px-2.5 text-left font-mono tabular-nums text-[#5C5C57]">
                            {b.initialBalance.toLocaleString()}
                          </td>
                          <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#15803D]">
                            +{b.periodInflow.toLocaleString()}
                          </td>
                          <td className="py-2 px-2.5 text-left font-mono tabular-nums font-semibold text-[#B91C1C]">
                            -{b.totalOutflow.toLocaleString()}
                          </td>
                          <td className="py-2 px-2.5 text-left font-mono tabular-nums font-bold text-[#0F5C52] bg-[#FBFBF9]">
                            {b.currentBalance.toLocaleString()}
                          </td>
                          <td className="py-2 px-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => setSelectedBankId(b.bank.id)}
                              className="px-2.5 py-1 bg-[#ECF5F3] hover:bg-[#DDF0EC] text-[#0F5C52] rounded-lg text-[11px] font-semibold transition"
                            >
                              مشاهده خط‌به‌خط
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-[#F2F2EE] border-t-2 border-[#D4D4CC] font-bold text-[#171717]">
                      <tr>
                        <td colSpan={4} className="py-2.5 px-3">
                          مجموع کل نقدینگی و گردش بانک‌ها و صندوق‌ها:
                        </td>
                        <td className="py-2.5 px-2.5 text-left font-mono tabular-nums">
                          {allBanksSummary.reduce((s, b) => s + b.initialBalance, 0).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#15803D]">
                          +{allBanksSummary.reduce((s, b) => s + b.periodInflow, 0).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#B91C1C]">
                          -{allBanksSummary.reduce((s, b) => s + b.totalOutflow, 0).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#0F5C52]">
                          {allBanksSummary.reduce((s, b) => s + b.currentBalance, 0).toLocaleString()}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </PinchZoomReportWrapper>
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== 5. BARCODE / REFERENCE CODE TRACEABILITY ==================== */}
      {section === 'trace' && (
        <div className="space-y-3">
          {!traceQuery.trim() ? (
            <div className="bg-white rounded-xl border border-[#E5E5DF] p-6 sm:p-8 text-center space-y-3.5">
              <div className="w-12 h-12 rounded-2xl bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center mx-auto">
                <QrCode className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#171717]">رهگیری کامل طاقه / بارکد با کد ارجاع</h3>
                <p className="text-xs text-[#5C5C57] mt-1 max-w-md mx-auto leading-relaxed">
                  کد ارجاع زیر بارکد (مثلاً <span className="font-mono font-bold text-[#0F5C52]" dir="ltr">REF-...</span>) را در کادر بالا تایپ کنید یا با دوربین بارکد QR / خطی روی طاقه را اسکن کنید تا کل سرگذشت کالا را ببینید.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowTraceScanner(true)}
                  className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition"
                >
                  <Camera className="w-4 h-4" />
                  <span>اسکن بارکد / QR با دوربین</span>
                </button>
              </div>
              {fabricLabels.length > 0 && (
                <div className="pt-2 flex flex-wrap items-center justify-center gap-1.5">
                  <span className="text-[11px] text-[#8A8A82]">نمونه لیبل‌های اخیر:</span>
                  {fabricLabels.slice(0, 6).map((lbl) => {
                    const ref = getLabelReferenceCode(lbl);
                    return (
                      <button
                        key={lbl.id}
                        type="button"
                        onClick={() => setTraceQuery(ref)}
                        className="px-2 py-1 rounded-lg bg-[#FBFBF9] hover:bg-[#ECF5F3] border border-[#E5E5DF] hover:border-[#C6E2DC] text-[11px] font-mono font-bold text-[#0F5C52] transition"
                        dir="ltr"
                      >
                        {ref}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : traceResults.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#E5E5DF] p-8 text-center text-xs text-[#8A8A82]">
              هیچ لیبل یا طاقه‌ای با کد «<span className="font-mono font-bold text-[#171717]">{traceQuery}</span>» یافت نشد.
            </div>
          ) : (
            traceResults.map((res) => (
              <div key={res.label.id} className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
                {/* Summary Banner */}
                <div className="bg-[#0F5C52] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-sm">{res.label.productTitle}</span>
                      <span className="px-2 py-0.5 rounded bg-white/15 text-[11px] font-mono font-bold" dir="ltr">
                        REF: {res.referenceCode}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/15 text-[10.5px] font-mono" dir="ltr">
                        {res.label.qrCode}
                      </span>
                    </div>
                    <div className="text-[11px] text-white/85 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span>وزن: <strong className="font-mono">{Number(res.label.weightKg).toFixed(2)} kg</strong></span>
                      <span>رنگ: <strong>{res.label.colorName}</strong></span>
                      <span>انبار فعلی: <strong>{res.currentWarehousePath}</strong></span>
                      <span>
                        وضعیت:{' '}
                        <strong>
                          {res.label.status === 'dispatched'
                            ? 'خارج‌شده / فروخته‌شده'
                            : res.label.status === 'reserved'
                            ? 'رزرو حواله خروج'
                            : res.label.status === 'adjusted_out'
                            ? 'کسری انبارگردانی'
                            : 'موجود در انبار'}
                        </strong>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLabelToPrint(res.label)}
                    className="px-3 py-1.5 bg-white text-[#0F5C52] hover:bg-[#ECF5F3] rounded-lg text-xs font-bold flex items-center gap-1.5 transition"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>چاپ مجدد لیبل</span>
                  </button>
                </div>

                {/* Chronological Lifecycle Timeline */}
                <div className="p-4 space-y-2.5">
                  <div className="text-xs font-bold text-[#171717]">خط زمانی کامل اتفاقات این لیبل ({res.events.length} رویداد)</div>
                  <div className="relative pr-5 space-y-3 border-r-2 border-[#C6E2DC]">
                    {res.events.map((ev) => (
                      <div key={ev.id} className="relative bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl p-3">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#0F5C52] ring-4 ring-[#ECF5F3] absolute -right-[26px] top-4" />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#171717]">{ev.title}</span>
                          <span className="text-[11px] font-mono text-[#5C5C57]">{ev.date}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-[#5C5C57] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="font-mono font-bold text-[#0F5C52]">{ev.reference}</span>
                          {ev.warehousePath && <span>• {ev.warehousePath}</span>}
                          {ev.counterparty && <span>• {ev.counterparty}</span>}
                        </div>
                        {ev.details && <div className="mt-1 text-[11px] text-[#8A8A82]">{ev.details}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {showTraceScanner && (
        <BarcodeTraceScannerModal
          onDetected={(code) => {
            setTraceQuery(code);
            setShowTraceScanner(false);
          }}
          onClose={() => setShowTraceScanner(false)}
        />
      )}

      {labelToPrint && (
        <FabricLabelPrintModal
          labels={[labelToPrint]}
          onClose={() => setLabelToPrint(null)}
        />
      )}
    </div>
  );
};
