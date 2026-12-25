import {
  AccountCategory,
  BankAccount,
  ChequeRecord,
  ConsumedBarcodeRecord,
  Contact,
  DispatchOrder,
  Expense,
  FabricLabel,
  FinancialTransaction,
  FinancialYearArchiveSnapshot,
  FinancialYearClosingSummary,
  Invoice,
  JournalVoucher,
  Product,
  VoucherItem,
} from '../types/accounting';
import {
  calculateBankCardex,
  calculateContactCardex,
  calculateProfitAndLoss,
  calculateTrialBalance,
  TrialBalanceItem,
} from './financialCalculations';

// ============================================================================
// 1. SINGLE-USE BARCODE VALIDATION & LIFECYCLE ENGINE
// ============================================================================

export function normalizeBarcode(code: string | undefined | null): string {
  return String(code || '').trim().toUpperCase();
}

export function buildConsumedBarcodeRecord(
  label: FabricLabel,
  soldYear: string,
  soldDate: string,
  invoiceNumber?: number
): ConsumedBarcodeRecord {
  const normalizedCode = normalizeBarcode(label.qrCode);
  return {
    id: `cb-${normalizedCode}-${Date.now()}`,
    qrCode: label.qrCode,
    normalizedCode,
    productId: label.productId,
    productTitle: label.productTitle,
    colorName: label.colorName,
    packageType: label.packageType,
    weightKg: Number(label.weightKg) || 0,
    soldDate: label.dispatchedDate || soldDate,
    soldYear,
    dispatchNumber: label.dispatchNumber,
    invoiceNumber,
    contactName: label.dispatchedToContactName,
    lockedAt: new Date().toISOString(),
  };
}

export function validateNewBarcode(
  qrCode: string,
  existingLabels: FabricLabel[],
  consumedBarcodes: ConsumedBarcodeRecord[],
  extraUsedNormalized?: Set<string>
): { valid: boolean; reason?: string } {
  const normalized = normalizeBarcode(qrCode);
  if (!normalized) {
    return { valid: false, reason: 'کد بارکد / QR نمی‌تواند خالی باشد.' };
  }

  const consumedMatch = consumedBarcodes.find((c) => c.normalizedCode === normalized);
  if (consumedMatch) {
    return {
      valid: false,
      reason: `بارکد «${qrCode}» قبلاً در سال مالی ${consumedMatch.soldYear} فروخته و خارج شده است (یک‌بارمصرف) و امکان ثبت یا استفاده مجدد آن وجود ندارد.`,
    };
  }

  const existingMatch = existingLabels.find((l) => normalizeBarcode(l.qrCode) === normalized);
  if (existingMatch) {
    if (existingMatch.status === 'dispatched') {
      return {
        valid: false,
        reason: `بارکد «${qrCode}» قبلاً فروخته و خارج شده است (یک‌بارمصرف) و امکان ثبت مجدد ندارد.`,
      };
    }
    return {
      valid: false,
      reason: `بارکد «${qrCode}» تکراری است و هم‌اکنون در انبار ثبت شده است.`,
    };
  }

  if (extraUsedNormalized && extraUsedNormalized.has(normalized)) {
    return {
      valid: false,
      reason: `بارکد «${qrCode}» در همین لیست ورودی بیش از یک بار تکرار شده است.`,
    };
  }

  return { valid: true };
}

export function validateBarcodeForSale(
  qrOrLabelId: string,
  fabricLabels: FabricLabel[],
  consumedBarcodes: ConsumedBarcodeRecord[],
  activeDispatchId?: string
): { valid: boolean; label?: FabricLabel; reason?: string } {
  const raw = String(qrOrLabelId || '').trim();
  if (!raw) {
    return { valid: false, reason: 'کد QR یا شناسه لیبل خالی است.' };
  }

  const normalized = normalizeBarcode(raw);

  // 1. Check permanent single-use consumed registry FIRST (covers prior closed years too)
  const consumedMatch = consumedBarcodes.find((c) => c.normalizedCode === normalized);
  if (consumedMatch) {
    return {
      valid: false,
      reason: `بارکد «${raw}» یک‌بارمصرف است و قبلاً در تاریخ ${consumedMatch.soldDate} (سال ${consumedMatch.soldYear}) فروخته شده است؛ امکان فروش مجدد وجود ندارد.`,
    };
  }

  // 2. Locate active label (by id, qrCode, or referenceCode)
  const label = fabricLabels.find(
    (l) =>
      normalizeBarcode(l.id) === normalized ||
      normalizeBarcode(l.qrCode) === normalized ||
      (l.referenceCode && normalizeBarcode(l.referenceCode) === normalized)
  );
  if (!label) {
    return {
      valid: false,
      reason: `هیچ طاقه/کامپکتی با بارکد «${raw}» در موجودی انبار یافت نشد.`,
    };
  }

  // 3. Double-check consumed registry against label's qrCode when looked up by label.id
  const consumedByQr = consumedBarcodes.find(
    (c) => c.normalizedCode === normalizeBarcode(label.qrCode)
  );
  if (consumedByQr || label.status === 'dispatched' || Boolean(label.finalInvoiceId) || Boolean(label.dispatchedDate)) {
    return {
      valid: false,
      label,
      reason: `بارکد «${label.qrCode}» قبلاً فروخته و از انبار خارج شده است (یک‌بارمصرف) و امکان فروش مجدد ندارد.`,
    };
  }

  // 4. Check reservation conflict
  if (label.status === 'reserved' && label.dispatchOrderId && label.dispatchOrderId !== activeDispatchId) {
    return {
      valid: false,
      label,
      reason: `بارکد «${label.qrCode}» هم‌اکنون در حواله خروج #${label.dispatchNumber || '?'} رزرو شده است.`,
    };
  }

  return { valid: true, label };
}

// ============================================================================
// 2. CHART OF ACCOUNTS (IRANIAN STANDARD) CRUD VALIDATION
// ============================================================================

export function validateAddAccount(
  account: Omit<AccountCategory, 'id'>,
  chartOfAccounts: AccountCategory[]
): { valid: boolean; message?: string } {
  const cleanCode = String(account.code || '').trim();
  const cleanTitle = String(account.title || '').trim();
  if (!cleanCode) return { valid: false, message: 'کد حسابداری الزامی است.' };
  if (!cleanTitle) return { valid: false, message: 'عنوان سرفصل حسابداری الزامی است.' };
  if (chartOfAccounts.some((a) => a.code.trim() === cleanCode)) {
    return { valid: false, message: `کد حساب «${cleanCode}» قبلاً در درختواره حساب‌ها ثبت شده است.` };
  }
  return { valid: true };
}

export function validateUpdateAccount(
  id: string,
  updates: Partial<AccountCategory>,
  chartOfAccounts: AccountCategory[]
): { valid: boolean; message?: string } {
  const existing = chartOfAccounts.find((a) => a.id === id);
  if (!existing) return { valid: false, message: 'سرفصل مورد نظر یافت نشد.' };

  if (updates.code !== undefined) {
    const cleanCode = String(updates.code).trim();
    if (!cleanCode) return { valid: false, message: 'کد حسابداری نمی‌تواند خالی باشد.' };
    if (chartOfAccounts.some((a) => a.id !== id && a.code.trim() === cleanCode)) {
      return { valid: false, message: `کد حساب «${cleanCode}» قبلاً برای سرفصل دیگری ثبت شده است.` };
    }
  }
  if (updates.title !== undefined && !String(updates.title).trim()) {
    return { valid: false, message: 'عنوان سرفصل نمی‌تواند خالی باشد.' };
  }
  return { valid: true };
}

export function validateDeleteAccount(
  id: string,
  chartOfAccounts: AccountCategory[],
  vouchers: JournalVoucher[]
): { valid: boolean; message?: string } {
  const acc = chartOfAccounts.find((a) => a.id === id);
  if (!acc) return { valid: false, message: 'سرفصل مورد نظر یافت نشد.' };

  // Block only if it has child accounts
  const children = chartOfAccounts.filter(
    (a) => a.id !== id && (a.parentCode === acc.code || (acc.level !== 'tafsili' && a.code.startsWith(acc.code) && a.code.length > acc.code.length && !a.parentCode))
  );
  if (children.length > 0) {
    return {
      valid: false,
      message: `سرفصل «${acc.code} - ${acc.title}» دارای ${children.length} زیرحساب است. ابتدا زیرحساب‌های آن را حذف یا منتقل نمایید.`,
    };
  }

  // Block only if referenced in existing journal vouchers (to protect double-entry integrity)
  const usedVoucherCount = vouchers.filter((v) =>
    v.items.some((item) => item.accountCode === acc.code)
  ).length;
  if (usedVoucherCount > 0) {
    return {
      valid: false,
      message: `سرفصل «${acc.code} - ${acc.title}» در ${usedVoucherCount} سند حسابداری دارای گردش است و جهت حفظ تراز دفاتر قابل حذف نیست.`,
    };
  }

  return { valid: true };
}

export function mergeStandardIranianAccounts(
  currentAccounts: AccountCategory[],
  standardAccounts: AccountCategory[]
): { merged: AccountCategory[]; addedCount: number } {
  const existingCodes = new Set(currentAccounts.map((a) => a.code.trim()));
  const missing = standardAccounts.filter((std) => !existingCodes.has(std.code.trim()));
  if (missing.length === 0) {
    return { merged: currentAccounts, addedCount: 0 };
  }
  const merged = [...currentAccounts, ...missing].sort((a, b) => a.code.localeCompare(b.code));
  return { merged, addedCount: missing.length };
}

// ============================================================================
// 3. IRANIAN STANDARD BALANCE SHEET ENGINE (ترازنامه استاندارد ایران)
// ============================================================================

export interface BalanceSheetLine {
  code: string;
  title: string;
  amount: number; // positive = normal side of section, negative = contra account (e.g. Accumulated Depreciation)
  isContra?: boolean;
}

export interface BalanceSheetResult {
  currentAssets: BalanceSheetLine[];
  nonCurrentAssets: BalanceSheetLine[];
  totalCurrentAssets: number;
  totalNonCurrentAssets: number;
  totalAssets: number;

  currentLiabilities: BalanceSheetLine[];
  nonCurrentLiabilities: BalanceSheetLine[];
  totalCurrentLiabilities: number;
  totalNonCurrentLiabilities: number;
  totalLiabilities: number;

  equityItems: BalanceSheetLine[];
  currentPeriodNetProfit: number;
  totalEquityBeforeProfit: number;
  totalEquity: number;

  totalLiabilitiesAndEquity: number;
  difference: number;
  isBalanced: boolean;
}

export function getPostingTrialItems(
  chartOfAccounts: AccountCategory[],
  trialItems: TrialBalanceItem[]
): TrialBalanceItem[] {
  // Determine which accounts are leaf posting accounts (accounts that have NO child accounts in chartOfAccounts,
  // or are moein/tafsili level with direct balances). To avoid double-counting parent & child in sums,
  // pick all accounts that have no descendant in chartOfAccounts.
  const parentCodes = new Set<string>();
  chartOfAccounts.forEach((a) => {
    if (a.parentCode) parentCodes.add(a.parentCode);
  });

  // Also mark group/kol as non-leaf if any other account starts with their code
  const allCodes = chartOfAccounts.map((a) => a.code);
  const nonLeafCodes = new Set<string>(parentCodes);
  chartOfAccounts.forEach((a) => {
    if (a.level === 'group' || a.level === 'kol') {
      if (allCodes.some((c) => c !== a.code && c.startsWith(a.code))) {
        nonLeafCodes.add(a.code);
      }
    }
  });

  return trialItems.filter((item) => !nonLeafCodes.has(item.code));
}

export function calculateBalanceSheet(
  chartOfAccounts: AccountCategory[],
  vouchers: JournalVoucher[],
  explicitNetProfit?: number
): BalanceSheetResult {
  const trial = calculateTrialBalance(chartOfAccounts, vouchers);
  const leafItems = getPostingTrialItems(chartOfAccounts, trial.items);

  const currentAssets: BalanceSheetLine[] = [];
  const nonCurrentAssets: BalanceSheetLine[] = [];
  const currentLiabilities: BalanceSheetLine[] = [];
  const nonCurrentLiabilities: BalanceSheetLine[] = [];
  const equityItems: BalanceSheetLine[] = [];

  // Net temporary accounts (Groups 5, 6, 7) from ledger — exact current-period Net Profit/Loss before closing
  let ledgerTempCreditMinusDebit = 0;

  leafItems.forEach((item) => {
    const netDebit = item.finalDebit - item.finalCredit; // >0 debit, <0 credit
    if (Math.abs(netDebit) < 0.001) return;

    const firstDigit = item.code.charAt(0);

    if (firstDigit === '1') {
      // Current Assets (normal debit; contra like 10303 ذخیره مطالبات مشکوک‌الوصول has credit balance -> negative)
      currentAssets.push({
        code: item.code,
        title: item.title,
        amount: netDebit,
        isContra: netDebit < 0,
      });
    } else if (firstDigit === '2') {
      // Non-Current Assets (normal debit; contra like 20201 استهلاک انباشته has credit balance -> negative)
      nonCurrentAssets.push({
        code: item.code,
        title: item.title,
        amount: netDebit,
        isContra: netDebit < 0,
      });
    } else if (firstDigit === '3') {
      // Liabilities (normal credit -> positive = -netDebit; non-current = 304xx)
      const creditAmt = -netDebit;
      const line: BalanceSheetLine = {
        code: item.code,
        title: item.title,
        amount: creditAmt,
        isContra: creditAmt < 0,
      };
      if (item.code.startsWith('304')) {
        nonCurrentLiabilities.push(line);
      } else {
        currentLiabilities.push(line);
      }
    } else if (firstDigit === '4') {
      // Equity (normal credit -> positive = -netDebit; contra like 40302 برداشت شرکا or زیان انباشته -> negative)
      const creditAmt = -netDebit;
      equityItems.push({
        code: item.code,
        title: item.title,
        amount: creditAmt,
        isContra: creditAmt < 0,
      });
    } else if (firstDigit === '5' || firstDigit === '6' || firstDigit === '7') {
      ledgerTempCreditMinusDebit += -netDebit;
    } else if (firstDigit === '8') {
      // Closing / Memorandum accounts: if 80101 still open, include in profit; if 80201 has balance, reflect appropriately
      if (item.code.startsWith('801')) {
        ledgerTempCreditMinusDebit += -netDebit;
      } else if (item.code.startsWith('802')) {
        if (netDebit > 0) {
          currentAssets.push({ code: item.code, title: item.title, amount: netDebit });
        } else {
          equityItems.push({ code: item.code, title: item.title, amount: -netDebit });
        }
      }
    }
  });

  const currentPeriodNetProfit =
    explicitNetProfit !== undefined ? explicitNetProfit : ledgerTempCreditMinusDebit;

  const totalCurrentAssets = currentAssets.reduce((s, i) => s + i.amount, 0);
  const totalNonCurrentAssets = nonCurrentAssets.reduce((s, i) => s + i.amount, 0);
  const totalAssets = totalCurrentAssets + totalNonCurrentAssets;

  const totalCurrentLiabilities = currentLiabilities.reduce((s, i) => s + i.amount, 0);
  const totalNonCurrentLiabilities = nonCurrentLiabilities.reduce((s, i) => s + i.amount, 0);
  const totalLiabilities = totalCurrentLiabilities + totalNonCurrentLiabilities;

  const totalEquityBeforeProfit = equityItems.reduce((s, i) => s + i.amount, 0);
  const totalEquity = totalEquityBeforeProfit + currentPeriodNetProfit;

  const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;
  const difference = Math.round(totalAssets - totalLiabilitiesAndEquity);
  const isBalanced = trial.isBalanced && Math.abs(difference) < 1;

  return {
    currentAssets,
    nonCurrentAssets,
    totalCurrentAssets,
    totalNonCurrentAssets,
    totalAssets,
    currentLiabilities,
    nonCurrentLiabilities,
    totalCurrentLiabilities,
    totalNonCurrentLiabilities,
    totalLiabilities,
    equityItems,
    currentPeriodNetProfit,
    totalEquityBeforeProfit,
    totalEquity,
    totalLiabilitiesAndEquity,
    difference,
    isBalanced,
  };
}

// ============================================================================
// 4. IRANIAN STANDARD YEAR-END CLOSING ENGINE + BARCODE STOCK CARRYOVER
// ============================================================================

export interface YearEndClosingPreview {
  isTrialBalanced: boolean;
  trialDifference: number;
  unbalancedVoucherCount: number;
  temporaryCreditAccounts: TrialBalanceItem[]; // Group 5/6/7 with Credit balance
  temporaryDebitAccounts: TrialBalanceItem[]; // Group 5/6/7 with Debit balance
  totalTemporaryCredits: number;
  totalTemporaryDebits: number;
  netProfit: number;
  permanentAssetCount: number;
  permanentLiabilityEquityCount: number;
  inStockBarcodesCount: number;
  inStockBarcodesKg: number;
  reservedBarcodesCount: number;
  dispatchedBarcodesCount: number;
  dispatchedBarcodesKg: number;
  pendingDispatchOrdersCount: number;
  balanceSheet: BalanceSheetResult;
}

export function previewYearEndClosing(
  chartOfAccounts: AccountCategory[],
  vouchers: JournalVoucher[],
  fabricLabels: FabricLabel[],
  dispatchOrders: DispatchOrder[]
): YearEndClosingPreview {
  const trial = calculateTrialBalance(chartOfAccounts, vouchers);
  const leafItems = getPostingTrialItems(chartOfAccounts, trial.items);

  const unbalancedVoucherCount = vouchers.filter((v) => {
    const td = v.items.reduce((s, i) => s + (Number(i.debit) || 0), 0);
    const tc = v.items.reduce((s, i) => s + (Number(i.credit) || 0), 0);
    return Math.abs(td - tc) >= 1;
  }).length;

  const tempItems = leafItems.filter(
    (it) =>
      (it.code.startsWith('5') || it.code.startsWith('6') || it.code.startsWith('7')) &&
      (it.finalDebit > 0 || it.finalCredit > 0)
  );

  const temporaryCreditAccounts = tempItems.filter((it) => it.finalCredit > 0);
  const temporaryDebitAccounts = tempItems.filter((it) => it.finalDebit > 0);

  const totalTemporaryCredits = temporaryCreditAccounts.reduce((s, it) => s + it.finalCredit, 0);
  const totalTemporaryDebits = temporaryDebitAccounts.reduce((s, it) => s + it.finalDebit, 0);
  const netProfit = totalTemporaryCredits - totalTemporaryDebits;

  const permanentAssetCount = leafItems.filter(
    (it) => (it.code.startsWith('1') || it.code.startsWith('2')) && (it.finalDebit > 0 || it.finalCredit > 0)
  ).length;
  const permanentLiabilityEquityCount = leafItems.filter(
    (it) => (it.code.startsWith('3') || it.code.startsWith('4')) && (it.finalDebit > 0 || it.finalCredit > 0)
  ).length;

  const inStockLabels = fabricLabels.filter((l) => l.status === 'in_stock');
  const reservedLabels = fabricLabels.filter((l) => l.status === 'reserved');
  const dispatchedLabels = fabricLabels.filter((l) => l.status === 'dispatched');
  const pendingDispatchOrdersCount = dispatchOrders.filter(
    (d) => d.status === 'pending_warehouse' || d.status === 'scanning'
  ).length;

  const balanceSheet = calculateBalanceSheet(chartOfAccounts, vouchers, netProfit);

  return {
    isTrialBalanced: trial.isBalanced && unbalancedVoucherCount === 0,
    trialDifference: Math.round(trial.totalTurnoverDebit - trial.totalTurnoverCredit),
    unbalancedVoucherCount,
    temporaryCreditAccounts,
    temporaryDebitAccounts,
    totalTemporaryCredits,
    totalTemporaryDebits,
    netProfit,
    permanentAssetCount,
    permanentLiabilityEquityCount,
    inStockBarcodesCount: inStockLabels.length,
    inStockBarcodesKg: Number(inStockLabels.reduce((s, l) => s + (Number(l.weightKg) || 0), 0).toFixed(2)),
    reservedBarcodesCount: reservedLabels.length,
    dispatchedBarcodesCount: dispatchedLabels.length,
    dispatchedBarcodesKg: Number(dispatchedLabels.reduce((s, l) => s + (Number(l.weightKg) || 0), 0).toFixed(2)),
    pendingDispatchOrdersCount,
    balanceSheet,
  };
}

export interface ExecuteYearEndClosingInput {
  yearToClose: string;
  newYear: string;
  closingDate: string;
  chartOfAccounts: AccountCategory[];
  vouchers: JournalVoucher[];
  invoices: Invoice[];
  expenses: Expense[];
  products: Product[];
  bankAccounts: BankAccount[];
  contacts: Contact[];
  cheques: ChequeRecord[];
  financialTransactions: FinancialTransaction[];
  fabricLabels: FabricLabel[];
  dispatchOrders: DispatchOrder[];
  consumedBarcodes: ConsumedBarcodeRecord[];
}

export interface ExecuteYearEndClosingResult {
  success: boolean;
  error?: string;
  netProfit: number;
  // Closed year artifacts
  closedYearVouchers: JournalVoucher[];
  tempClosingVoucher: JournalVoucher | null;
  retainedEarningsVoucher: JournalVoucher | null;
  closingVoucher: JournalVoucher;
  archiveSnapshot: FinancialYearArchiveSnapshot;
  closingSummary: FinancialYearClosingSummary;
  // New financial year state
  openingVoucher: JournalVoucher;
  nextYearVouchers: JournalVoucher[];
  nextYearBankAccounts: BankAccount[];
  nextYearContacts: Contact[];
  nextYearProducts: Product[];
  nextYearCheques: ChequeRecord[];
  nextYearFabricLabels: FabricLabel[];
  updatedConsumedBarcodes: ConsumedBarcodeRecord[];
}

export function executeYearEndClosing(
  input: ExecuteYearEndClosingInput
): ExecuteYearEndClosingResult {
  const {
    yearToClose,
    newYear,
    closingDate,
    chartOfAccounts,
    vouchers,
    invoices,
    expenses,
    products,
    bankAccounts,
    contacts,
    cheques,
    financialTransactions,
    fabricLabels,
    dispatchOrders,
    consumedBarcodes,
  } = input;

  const emptyFailure = (error: string): ExecuteYearEndClosingResult => ({
    success: false,
    error,
    netProfit: 0,
    closedYearVouchers: vouchers,
    tempClosingVoucher: null,
    retainedEarningsVoucher: null,
    closingVoucher: {} as JournalVoucher,
    archiveSnapshot: {
      year: yearToClose,
      vouchers,
      invoices,
      expenses,
      cheques,
      financialTransactions,
      fabricLabels,
      dispatchOrders,
    },
    closingSummary: {
      netProfit: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      totalEquity: 0,
      transferredBarcodesCount: 0,
      transferredBarcodesKg: 0,
      archivedSoldBarcodesCount: 0,
      closedAt: closingDate,
    },
    openingVoucher: {} as JournalVoucher,
    nextYearVouchers: [],
    nextYearBankAccounts: bankAccounts,
    nextYearContacts: contacts,
    nextYearProducts: products,
    nextYearCheques: cheques,
    nextYearFabricLabels: fabricLabels,
    updatedConsumedBarcodes: consumedBarcodes,
  });

  if (!yearToClose || !newYear || yearToClose === newYear) {
    return emptyFailure('سال مالی جدید باید متفاوت از سال مالی جاری باشد.');
  }

  // 1. Verify Trial Balance & P&L before closing
  const preview = previewYearEndClosing(chartOfAccounts, vouchers, fabricLabels, dispatchOrders);
  if (!preview.isTrialBalanced) {
    return emptyFailure(
      `تراز آزمایشی متعادل نیست (اختلاف: ${preview.trialDifference.toLocaleString()}). پیش از بستن سال مالی باید اسناد ناتراز اصلاح شوند.`
    );
  }
  if (preview.reservedBarcodesCount > 0) {
    return emptyFailure(
      `${preview.reservedBarcodesCount} طاقه/بارکد در حواله‌های خروج نیمه‌تمام رزرو شده است. ابتدا حواله‌های در حال اسکن را نهایی یا لغو نمایید.`
    );
  }

  const pnl = calculateProfitAndLoss(invoices, expenses, products, vouchers, chartOfAccounts);
  const netProfit = preview.netProfit;

  // Verify ledger P&L matches temporary closing netProfit
  if (Math.abs(pnl.netProfit - netProfit) >= 1) {
    return emptyFailure(
      `مغایرت داخلی بین سود و زیان دفتر کل (${pnl.netProfit.toLocaleString()}) و مانده حساب‌های موقت (${netProfit.toLocaleString()}) شناسایی شد.`
    );
  }

  const nowIsoDate = new Date().toISOString().split('T')[0];
  let nextVoucherNo = vouchers.length > 0 ? Math.max(...vouchers.map((v) => v.voucherNumber)) + 1 : 101;
  const closedVouchers: JournalVoucher[] = [...vouchers];

  // Helper to resolve account title
  const getAccountTitle = (code: string, fallback: string) =>
    chartOfAccounts.find((a) => a.code === code)?.title || fallback;

  // =========================================================================
  // STEP 1: Close ALL temporary accounts (Groups 5, 6, 7) to 80101 (خلاصه سود و زیان)
  // Includes BOTH Credit balances (Sales 50101, Purchase Discounts 60302, Other Income 503xx)
  // AND Debit balances (Sales Returns 50201, Sales Discounts 50202, COGS 60101, Expenses 7xxxx)
  // =========================================================================
  let tempClosingVoucher: JournalVoucher | null = null;
  const tempClosingItems: VoucherItem[] = [];

  preview.temporaryCreditAccounts.forEach((it, idx) => {
    tempClosingItems.push({
      id: `tci-crd-${yearToClose}-${idx}-${it.code}`,
      accountCode: it.code,
      accountTitle: it.title,
      debit: it.finalCredit,
      credit: 0,
      description: `بستن حساب موقت بستانکار به خلاصه سود و زیان سال ${yearToClose}`,
    });
  });

  preview.temporaryDebitAccounts.forEach((it, idx) => {
    tempClosingItems.push({
      id: `tci-deb-${yearToClose}-${idx}-${it.code}`,
      accountCode: it.code,
      accountTitle: it.title,
      debit: 0,
      credit: it.finalDebit,
      description: `بستن حساب موقت بدهکار به خلاصه سود و زیان سال ${yearToClose}`,
    });
  });

  if (tempClosingItems.length > 0) {
    if (netProfit > 0) {
      tempClosingItems.push({
        id: `tci-summary-${yearToClose}`,
        accountCode: '80101',
        accountTitle: getAccountTitle('80101', 'خلاصه سود و زیان (بستن حساب‌های موقت)'),
        debit: 0,
        credit: netProfit,
        description: `شناسایی سود خالص عملکرد سال مالی ${yearToClose}`,
      });
    } else if (netProfit < 0) {
      tempClosingItems.push({
        id: `tci-summary-${yearToClose}`,
        accountCode: '80101',
        accountTitle: getAccountTitle('80101', 'خلاصه سود و زیان (بستن حساب‌های موقت)'),
        debit: Math.abs(netProfit),
        credit: 0,
        description: `شناسایی زیان خالص عملکرد سال مالی ${yearToClose}`,
      });
    }

    const td = tempClosingItems.reduce((s, i) => s + i.debit, 0);
    const tc = tempClosingItems.reduce((s, i) => s + i.credit, 0);

    tempClosingVoucher = {
      id: `vch-close-temp-${yearToClose}-${Date.now()}`,
      voucherNumber: nextVoucherNo++,
      date: `${yearToClose}/12/29`,
      gregorianDate: nowIsoDate,
      referenceNumber: `CLOSE-TEMP-${yearToClose}`,
      description: `سند بستن کلیه حساب‌های موقت (درآمدها، بهای تمام‌شده، برگشتی‌ها و هزینه‌ها) به خلاصه سود و زیان سال ${yearToClose}`,
      type: 'closing',
      status: 'permanent',
      isAutoGenerated: true,
      sourceType: 'closing',
      totalDebit: td,
      totalCredit: tc,
      items: tempClosingItems,
      createdAt: closingDate,
    };
    closedVouchers.push(tempClosingVoucher);
  }

  // =========================================================================
  // STEP 2: Transfer 80101 (خلاصه سود و زیان) -> 40201 (سود/زیان انباشته سنواتی)
  // =========================================================================
  let retainedEarningsVoucher: JournalVoucher | null = null;
  if (Math.abs(netProfit) >= 1) {
    const absProfit = Math.abs(netProfit);
    const retainedItems: VoucherItem[] = [
      {
        id: `rei-1-${yearToClose}`,
        accountCode: '80101',
        accountTitle: getAccountTitle('80101', 'خلاصه سود و زیان (بستن حساب‌های موقت)'),
        debit: netProfit > 0 ? absProfit : 0,
        credit: netProfit < 0 ? absProfit : 0,
        description: `بستن حساب خلاصه سود و زیان سال مالی ${yearToClose}`,
      },
      {
        id: `rei-2-${yearToClose}`,
        accountCode: '40201',
        accountTitle: getAccountTitle('40201', 'سود/زیان انباشته سنواتی'),
        debit: netProfit < 0 ? absProfit : 0,
        credit: netProfit > 0 ? absProfit : 0,
        description: `انتقال ${netProfit > 0 ? 'سود' : 'زیان'} خالص سال مالی ${yearToClose} به سود و زیان انباشته سنواتی`,
      },
    ];

    retainedEarningsVoucher = {
      id: `vch-close-re-${yearToClose}-${Date.now()}`,
      voucherNumber: nextVoucherNo++,
      date: `${yearToClose}/12/29`,
      gregorianDate: nowIsoDate,
      referenceNumber: `CLOSE-RETAINED-${yearToClose}`,
      description: `سند انتقال ${netProfit > 0 ? 'سود' : 'زیان'} خالص سال مالی ${yearToClose} به حساب سود/زیان انباشته سنواتی (۴۰۲۰۱)`,
      type: 'closing',
      status: 'permanent',
      isAutoGenerated: true,
      sourceType: 'closing',
      totalDebit: absProfit,
      totalCredit: absProfit,
      items: retainedItems,
      createdAt: closingDate,
    };
    closedVouchers.push(retainedEarningsVoucher);
  }

  // =========================================================================
  // STEP 3: Recompute Post-Temporary-Closing Trial Balance!
  // Now 40201 ALREADY includes netProfit, all Groups 5/6/7 & 80101 are ZERO,
  // and sum(Permanent Final Debits) === sum(Permanent Final Credits) EXACTLY!
  // =========================================================================
  const postTempTrial = calculateTrialBalance(chartOfAccounts, closedVouchers);
  const postTempLeafItems = getPostingTrialItems(chartOfAccounts, postTempTrial.items);

  const permanentDebitBalances = postTempLeafItems.filter((it) => it.finalDebit > 0);
  const permanentCreditBalances = postTempLeafItems.filter((it) => it.finalCredit > 0);

  const sumPermDebit = permanentDebitBalances.reduce((s, it) => s + it.finalDebit, 0);
  const sumPermCredit = permanentCreditBalances.reduce((s, it) => s + it.finalCredit, 0);

  if (Math.abs(sumPermDebit - sumPermCredit) >= 1) {
    return emptyFailure(
      `خطای بحرانی در تراز حساب‌های دائمی پس از بستن حساب‌های موقت (بدهکار: ${sumPermDebit.toLocaleString()}، بستانکار: ${sumPermCredit.toLocaleString()}).`
    );
  }

  // Closing Voucher for Closed Year: zeros ALL remaining permanent accounts cleanly
  const closingPermItems: VoucherItem[] = [];
  permanentCreditBalances.forEach((it, idx) => {
    closingPermItems.push({
      id: `cpi-c-${yearToClose}-${idx}-${it.code}`,
      accountCode: it.code,
      accountTitle: it.title,
      debit: it.finalCredit,
      credit: 0,
      description: `سند اختتامیه سال ${yearToClose} - بستن مانده بستانکار ${it.title}`,
    });
  });
  permanentDebitBalances.forEach((it, idx) => {
    closingPermItems.push({
      id: `cpi-d-${yearToClose}-${idx}-${it.code}`,
      accountCode: it.code,
      accountTitle: it.title,
      debit: 0,
      credit: it.finalDebit,
      description: `سند اختتامیه سال ${yearToClose} - بستن مانده بدهکار ${it.title}`,
    });
  });

  const closingVoucher: JournalVoucher = {
    id: `vch-closing-${yearToClose}-${Date.now()}`,
    voucherNumber: nextVoucherNo++,
    date: `${yearToClose}/12/29`,
    gregorianDate: nowIsoDate,
    referenceNumber: `CLOSING-${yearToClose}`,
    description: `سند اختتامیه کلیه حساب‌های ترازنامه‌ای (دائمی) سال مالی ${yearToClose}`,
    type: 'closing',
    status: 'permanent',
    isAutoGenerated: true,
    sourceType: 'closing',
    totalDebit: sumPermCredit,
    totalCredit: sumPermDebit,
    items: closingPermItems,
    createdAt: closingDate,
  };
  closedVouchers.push(closingVoucher);

  // =========================================================================
  // STEP 4: Opening Voucher for New Financial Year (Voucher #1)
  // Exact mirror of Post-Temp-Closing Permanent Balances (ZERO plug!)
  // =========================================================================
  const openingItems: VoucherItem[] = [];
  permanentDebitBalances.forEach((it, idx) => {
    openingItems.push({
      id: `opi-d-${newYear}-${idx}-${it.code}`,
      accountCode: it.code,
      accountTitle: it.title,
      debit: it.finalDebit,
      credit: 0,
      description: `سند افتتاحیه سال ${newYear} - انتقال مانده بدهکار از سال ${yearToClose}`,
    });
  });
  permanentCreditBalances.forEach((it, idx) => {
    openingItems.push({
      id: `opi-c-${newYear}-${idx}-${it.code}`,
      accountCode: it.code,
      accountTitle: it.title,
      debit: 0,
      credit: it.finalCredit,
      description: `سند افتتاحیه سال ${newYear} - انتقال مانده بستانکار از سال ${yearToClose}`,
    });
  });

  const openingVoucher: JournalVoucher = {
    id: `vch-opening-${newYear}-${Date.now()}`,
    voucherNumber: 1,
    date: `${newYear}/01/01`,
    gregorianDate: nowIsoDate,
    referenceNumber: `OPENING-${newYear}`,
    description: `سند افتتاحیه سال مالی ${newYear} (انتقال قطعی مانده حساب‌های ترازنامه‌ای از سال مالی ${yearToClose})`,
    type: 'opening',
    status: 'permanent',
    isAutoGenerated: true,
    sourceType: 'opening',
    totalDebit: sumPermDebit,
    totalCredit: sumPermCredit,
    items: openingItems,
    createdAt: closingDate,
  };

  // =========================================================================
  // STEP 5: Carry over sub-ledgers (Banks, Contacts, Products, Pending Cheques)
  // =========================================================================
  const nextYearBankAccounts: BankAccount[] = bankAccounts.map((bank) => {
    const cardex = calculateBankCardex(
      bank,
      invoices,
      expenses,
      vouchers,
      financialTransactions,
      cheques
    );
    return {
      ...bank,
      initialBalance: cardex.currentBalance,
    };
  });

  const nextYearContacts: Contact[] = contacts.map((contact) => {
    const cardex = calculateContactCardex(
      contact,
      invoices,
      vouchers,
      expenses,
      financialTransactions,
      cheques
    );
    return {
      ...contact,
      initialBalance: cardex.finalBalance,
      initialBalanceType:
        cardex.finalBalance === 0
          ? 'none'
          : cardex.finalBalanceType === 'بستانکار'
          ? 'credit'
          : 'debit',
    };
  });

  const nextYearProducts: Product[] = products.map((p) => ({
    ...p,
    initialStock: Number(p.stockQuantity) || 0,
    stockAdjustments: [],
  }));

  const nextYearCheques: ChequeRecord[] = cheques
    .filter((ch) => ch.status === 'pending' || ch.status === 'deposited')
    .map((ch) => ({ ...ch }));

  // =========================================================================
  // STEP 6: BARCODE CARRYOVER & SINGLE-USE PERMANENT LOCK
  // ONLY status === 'in_stock' barcodes transfer to the new financial year!
  // ALL status === 'dispatched' barcodes are archived in yearToClose AND
  // permanently locked in consumedBarcodes so they can NEVER be sold again!
  // =========================================================================
  const existingConsumedSet = new Set(consumedBarcodes.map((c) => c.normalizedCode));
  const newlyConsumed: ConsumedBarcodeRecord[] = [];
  const invoiceMap = new Map(invoices.map((inv) => [inv.id, inv]));

  fabricLabels
    .filter((l) => l.status === 'dispatched')
    .forEach((lbl) => {
      const norm = normalizeBarcode(lbl.qrCode);
      if (norm && !existingConsumedSet.has(norm)) {
        existingConsumedSet.add(norm);
        const linkedInv = lbl.finalInvoiceId ? invoiceMap.get(lbl.finalInvoiceId) : undefined;
        newlyConsumed.push(
          buildConsumedBarcodeRecord(
            lbl,
            yearToClose,
            lbl.dispatchedDate || closingDate,
            linkedInv?.invoiceNumber
          )
        );
      }
    });

  const updatedConsumedBarcodes: ConsumedBarcodeRecord[] = [
    ...newlyConsumed,
    ...consumedBarcodes,
  ];

  const nextYearFabricLabels: FabricLabel[] = fabricLabels
    .filter((l) => l.status === 'in_stock')
    .map((l) => ({
      ...l,
      entryType: 'opening' as const,
      entryDate: `${newYear}/01/01`,
      carriedOverFromYear: yearToClose,
      dispatchOrderId: undefined,
      dispatchNumber: undefined,
      finalInvoiceId: undefined,
      dispatchedDate: undefined,
      dispatchedToContactId: undefined,
      dispatchedToContactName: undefined,
    }));

  const transferredBarcodesKg = Number(
    nextYearFabricLabels.reduce((s, l) => s + (Number(l.weightKg) || 0), 0).toFixed(2)
  );
  const archivedSoldBarcodesCount = fabricLabels.filter((l) => l.status === 'dispatched').length;

  const postClosingBalanceSheet = calculateBalanceSheet(chartOfAccounts, [openingVoucher], 0);

  const archiveSnapshot: FinancialYearArchiveSnapshot = {
    year: yearToClose,
    vouchers: closedVouchers,
    invoices,
    expenses,
    cheques,
    financialTransactions,
    fabricLabels,
    dispatchOrders,
  };

  const closingSummary: FinancialYearClosingSummary = {
    netProfit,
    totalAssets: postClosingBalanceSheet.totalAssets,
    totalLiabilities: postClosingBalanceSheet.totalLiabilities,
    totalEquity: postClosingBalanceSheet.totalEquity,
    transferredBarcodesCount: nextYearFabricLabels.length,
    transferredBarcodesKg,
    archivedSoldBarcodesCount,
    closedAt: closingDate,
  };

  return {
    success: true,
    netProfit,
    closedYearVouchers: closedVouchers,
    tempClosingVoucher,
    retainedEarningsVoucher,
    closingVoucher,
    archiveSnapshot,
    closingSummary,
    openingVoucher,
    nextYearVouchers: [openingVoucher],
    nextYearBankAccounts,
    nextYearContacts,
    nextYearProducts,
    nextYearCheques,
    nextYearFabricLabels,
    updatedConsumedBarcodes,
  };
}
