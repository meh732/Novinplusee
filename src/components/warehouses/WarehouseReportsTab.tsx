import React, { useMemo, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import {
  calculateWarehouseMovements,
  calculateWarehouseItemCardex,
  calculateContactCardex,
  calculateBankCardex,
  type WarehouseCardexMovementKind,
} from '../../utils/financialCalculations';
import { getWarehouseFullPath } from '../../utils/warehouseUtils';
import { getProductDisplayUnit } from '../../utils/productUnits';
import { formatCurrency, numberToWordsPersian } from '../../utils/dateUtils';
import {
  exportStructuredExcel,
  exportStructuredPdf,
  type ExcelSheetDefinition,
  type ExportColumn,
} from '../../utils/reportExportUtils';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import {
  ArrowLeftRight,
  Package,
  Users,
  Landmark,
  FileSpreadsheet,
  FileText,
  Search,
  Layers,
  Filter,
  RotateCcw,
} from 'lucide-react';

export type StatementSection =
  | 'movements'
  | 'product_cardex'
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
  defaultSection = 'movements',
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

  const handleExportCurrentPdf = () => {
    if (section === 'movements') {
      const { columns, rows, totalsRow, sheet } = buildMovementsExport();
      exportStructuredPdf({
        companyName: settings.companyName,
        reportTitle: sheet.reportTitle,
        subtitle: sheet.subtitle,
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
      });
    } else if (section === 'product_cardex') {
      const data = buildProductCardexExport();
      if (data && activeProduct && productCardex) {
        exportStructuredPdf({
          companyName: settings.companyName,
          reportTitle: data.sheet.reportTitle,
          subtitle: data.sheet.subtitle,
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
        });
      }
    } else if (section === 'contact_statement') {
      const data = buildContactStatementExport();
      if (data && activeContact && contactCardex) {
        exportStructuredPdf({
          companyName: settings.companyName,
          reportTitle: data.sheet.reportTitle,
          subtitle: data.sheet.subtitle,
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
        });
      }
    } else if (section === 'bank_statement') {
      const data = buildBankStatementExport();
      exportStructuredPdf({
        companyName: settings.companyName,
        reportTitle: data.sheet.reportTitle,
        subtitle: data.sheet.subtitle,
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
      });
    }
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

  return (
    <div className="space-y-3">
      {/* Compact Top Control Bar: Sub-Report Switcher + Export Buttons */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center p-0.5 bg-[#EFEFEA] rounded-lg gap-0.5 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setSection('product_cardex')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
              section === 'product_cardex'
                ? 'bg-white text-[#171717] shadow-2xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <Package className={`w-3.5 h-3.5 ${section === 'product_cardex' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
            <span>کاردکس کالا (تاریخچه ورود و خروج)</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('movements')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
              section === 'movements'
                ? 'bg-white text-[#171717] shadow-2xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <ArrowLeftRight className={`w-3.5 h-3.5 ${section === 'movements' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
            <span>دفتر کل ورود و خروج انبارها</span>
          </button>

          {!warehouseOnly && (
            <>
              <button
                type="button"
                onClick={() => setSection('contact_statement')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                  section === 'contact_statement'
                    ? 'bg-white text-[#171717] shadow-2xs'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <Users className={`w-3.5 h-3.5 ${section === 'contact_statement' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
                <span>صورتحساب اشخاص و مشتریان</span>
              </button>

              <button
                type="button"
                onClick={() => setSection('bank_statement')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                  section === 'bank_statement'
                    ? 'bg-white text-[#171717] shadow-2xs'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <Landmark className={`w-3.5 h-3.5 ${section === 'bank_statement' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
                <span>صورتحساب بانک‌ها و صندوق</span>
              </button>
            </>
          )}
        </div>

        {/* Direct Export Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportCurrentExcel}
            className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>خروجی اکسل (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={handleExportCurrentPdf}
            className="px-3 py-1.5 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#D4D4CC] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-[#0F5C52]" />
            <span>خروجی PDF رسمی</span>
          </button>

          <button
            type="button"
            onClick={handleExportMasterWorkbook}
            title="دریافت فایل اکسل چندصفحه‌ای شامل تمام گزارش‌های انبار، کالاها، اشخاص و بانک‌ها"
            className="px-2.5 py-1.5 bg-[#ECF5F3] hover:bg-[#DDF0EC] text-[#0F5C52] border border-[#C6E2DC] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">اکسل جامع (همه شیت‌ها)</span>
            <span className="sm:hidden">اکسل جامع</span>
          </button>
        </div>
      </div>

      {/* Compact Contextual Filter Bar */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] p-2.5 flex flex-wrap items-center gap-2 text-xs">
        <div className="flex items-center gap-1 text-[#8A8A82] pl-1">
          <Filter className="w-3.5 h-3.5" />
          <span className="hidden md:inline font-medium">فیلتر:</span>
        </div>

        {section === 'movements' && (
          <>
            <select
              value={selectedWarehouseId}
              onChange={(e) => setSelectedWarehouseId(e.target.value)}
              className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none min-w-[160px]"
            >
              <option value="all">همه انبارها و زیرانبارها</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {getWarehouseFullPath(w.id, warehouses)}
                </option>
              ))}
            </select>

            <select
              value={movementProductId}
              onChange={(e) => setMovementProductId(e.target.value)}
              className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none min-w-[150px]"
            >
              <option value="all">همه کالاها</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.code})
                </option>
              ))}
            </select>

            <select
              value={movementDirection}
              onChange={(e) => setMovementDirection(e.target.value as 'all' | 'in' | 'out')}
              className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none"
            >
              <option value="all">ورود و خروج</option>
              <option value="in">فقط ورود (وارده)</option>
              <option value="out">فقط خروج (صادره)</option>
            </select>
          </>
        )}

        {section === 'product_cardex' && (
          <>
            <select
              value={activeProduct?.id || ''}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-semibold outline-none min-w-[220px]"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.code}) — موجودی: {p.stockQuantity} {p.unit}
                </option>
              ))}
            </select>

            <select
              value={selectedWarehouseId}
              onChange={(e) => setSelectedWarehouseId(e.target.value)}
              className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none min-w-[165px]"
            >
              <option value="all">همه انبارها و زیرانبارها</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {getWarehouseFullPath(w.id, warehouses)}
                </option>
              ))}
            </select>
          </>
        )}

        {section === 'contact_statement' && (
          <>
            <select
              value={activeContact?.id || ''}
              onChange={(e) => setSelectedContactId(e.target.value)}
              className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-semibold outline-none min-w-[220px]"
            >
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>

            <select
              value={contactDocFilter}
              onChange={(e) =>
                setContactDocFilter(
                  e.target.value as 'all' | 'invoices' | 'receipts_payments' | 'cheques'
                )
              }
              className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none"
            >
              <option value="all">همه ردیف‌ها (فاکتور، واریز، برداشت، چک)</option>
              <option value="invoices">فقط فاکتورها و مرجوعی</option>
              <option value="receipts_payments">فقط واریز، برداشت، دریافت و پرداخت</option>
              <option value="cheques">فقط چک‌ها</option>
            </select>
          </>
        )}

        {section === 'bank_statement' && (
          <select
            value={selectedBankId}
            onChange={(e) => setSelectedBankId(e.target.value)}
            className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-semibold outline-none min-w-[220px]"
          >
            <option value="all">نمای تجمیعی همه بانک‌ها، صندوق‌ها و کارتخوان‌ها</option>
            {bankAccounts.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title} ({b.code})
              </option>
            ))}
          </select>
        )}

        {/* Date Range */}
        <input
          type="text"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          placeholder="از تاریخ (1404/01/01)"
          className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none w-32 text-center"
        />
        <input
          type="text"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          placeholder="تا تاریخ (1404/12/29)"
          className="bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none w-32 text-center"
        />

        {/* Search */}
        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو در شرح، کد QR، شماره مدرک، بانک..."
            className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg pr-8 pl-2.5 py-1.5 text-xs outline-none"
          />
        </div>

        {(fromDate || toDate || searchQuery || selectedWarehouseId !== 'all' || movementProductId !== 'all' || movementDirection !== 'all' || contactDocFilter !== 'all') && (
          <button
            type="button"
            onClick={resetFilters}
            title="پاک کردن فیلترها"
            className="px-2.5 py-1.5 bg-[#F2F2EE] hover:bg-[#E5E5DF] text-[#5C5C57] rounded-lg text-xs font-medium flex items-center gap-1 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>حذف فیلتر</span>
          </button>
        )}
      </div>

      {/* SECTION 1: WAREHOUSE IN/OUT MOVEMENTS */}
      {section === 'movements' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 bg-white rounded-xl border border-[#E5E5DF] divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#EFEFEA]">
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">تعداد ردیف حرکت انبار</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                {warehouseMovements.rows.length} ردیف{' '}
                <span className="text-[11px] font-normal text-[#8A8A82]">
                  ({warehouseMovements.inCount} ورود / {warehouseMovements.outCount} خروج)
                </span>
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">جمع کل وارده (ورود به انبار)</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                +{fmtQty(warehouseMovements.totalInQty)}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">جمع کل صادره (خروج از انبار)</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#B91C1C] mt-0.5">
                -{fmtQty(warehouseMovements.totalOutQty)}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">مانده نهایی خط آخر</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#0F5C52] mt-0.5">
                {fmtQty(warehouseMovements.netBalance)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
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
                          {r.qrOrRef}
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

      {/* SECTION 2: PURE PHYSICAL WAREHOUSE ITEM CARDEX (تاریخچه واقعی ورود و خروج کالا — بدون نمایش فاکتور مالی) */}
      {section === 'product_cardex' && activeProduct && productCardex && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 bg-white rounded-xl border border-[#E5E5DF] divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#EFEFEA]">
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">موجودی اول دوره انبار</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                {fmtQty(productCardex.initialStock)} {activeProduct.unit}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">جمع وارده به انبار (رسید / انتقال)</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                +{fmtQty(productCardex.totalInQty)} {activeProduct.unit}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">جمع صادره از انبار (حواله / خروج)</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#B91C1C] mt-0.5">
                -{fmtQty(productCardex.totalOutQty)} {activeProduct.unit}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">
                مانده فیزیکی انبار
                {productCardex.inStockLabelsCount > 0
                  ? ` · ${productCardex.inStockLabelsCount} طاقه/کامپکت (${productCardex.inStockLabelsWeight} kg)`
                  : productCardex.transferQty > 0
                  ? ` · انتقال بین‌انبار: ${fmtQty(productCardex.transferQty)} ${activeProduct.unit}`
                  : ''}
              </div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#0F5C52] mt-0.5">
                {fmtQty(productCardex.currentBalance)} {activeProduct.unit}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
            <PinchZoomReportWrapper contentMinWidth={860}>
              <table className="w-full text-right text-xs">
                <thead className="bg-[#FBFBF9] border-b border-[#E5E5DF] text-[#5C5C57] font-semibold">
                  <tr>
                    <th className="py-2 px-2 text-center w-9">#</th>
                    <th className="py-2 px-2.5 font-mono w-24">تاریخ</th>
                    <th className="py-2 px-2.5 w-44">نوع حرکت انبار</th>
                    <th className="py-2 px-2.5 font-mono">شماره رسید / حواله / QR</th>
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
                      <td colSpan={10} className="py-10 text-center text-[#8A8A82]">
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
                      <td colSpan={7} className="py-2.5 px-3">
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

      {/* SECTION 3: CONTACT / CUSTOMER STATEMENT */}
      {section === 'contact_statement' && activeContact && contactCardex && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 bg-white rounded-xl border border-[#E5E5DF] divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#EFEFEA]">
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">مانده اول دوره ({activeContact.name})</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                {formatCurrency(contactCardex.initialBalance, settings.currency)}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">جمع بدهکار (فروش / پرداخت به شخص)</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#B91C1C] mt-0.5">
                {formatCurrency(contactCardex.totalDebit, settings.currency)}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">جمع بستانکار (واریز / دریافت / خرید)</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                {formatCurrency(contactCardex.totalCredit, settings.currency)}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#5C5C57]">مانده قطعی نهایی</div>
              <div
                className={`text-sm font-bold font-mono tabular-nums mt-0.5 ${
                  contactCardex.finalBalanceType === 'بدهکار'
                    ? 'text-[#B91C1C]'
                    : contactCardex.finalBalanceType === 'بستانکار'
                    ? 'text-[#15803D]'
                    : 'text-[#0F5C52]'
                }`}
              >
                {formatCurrency(contactCardex.finalBalance, settings.currency)}{' '}
                <span className="text-[11px] font-sans">({contactCardex.finalBalanceType})</span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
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

      {/* SECTION 4: BANK / CASH / POS STATEMENTS */}
      {section === 'bank_statement' && (
        <div className="space-y-3">
          {activeBank && bankCardex ? (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 bg-white rounded-xl border border-[#E5E5DF] divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#EFEFEA]">
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-[#5C5C57]">موجودی اول دوره ({activeBank.title})</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                    {formatCurrency(bankCardex.initialBalance, settings.currency)}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-[#5C5C57]">واریزی‌های طی دوره</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                    +{formatCurrency(bankCardex.periodInflow, settings.currency)}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-[#5C5C57]">برداشت‌های طی دوره</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#B91C1C] mt-0.5">
                    -{formatCurrency(bankCardex.totalOutflow, settings.currency)}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-[#5C5C57]">موجودی لحظه‌ای قطعی</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#0F5C52] mt-0.5">
                    {formatCurrency(bankCardex.currentBalance, settings.currency)}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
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
            /* All Banks Summary Table */
            <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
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
          )}
        </div>
      )}
    </div>
  );
};
