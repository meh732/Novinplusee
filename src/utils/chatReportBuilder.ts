import {
  AccountCategory,
  BankAccount,
  ChequeRecord,
  CompanySettings,
  Contact,
  DispatchOrder,
  Expense,
  FinancialTransaction,
  Invoice,
  JournalVoucher,
  Product,
} from '../types/accounting';
import {
  calculateContactCardex,
  calculateProfitAndLoss,
  calculateTrialBalance,
} from './financialCalculations';
import { calculateChequesRas, getChequeStatusLabel } from './chequeUtils';
import { formatCurrency, getCurrentShamsiDate } from './dateUtils';
import { ExportColumn } from './reportExportUtils';

export interface ChatUser {
  id: string;
  username: string;
  fullName: string;
  role: 'admin' | 'manager' | 'accountant' | 'warehouse' | 'cashier' | 'viewer' | string;
  isSelf?: boolean;
}

export interface ChatMemberInfo {
  userId: string;
  username: string;
  fullName: string;
  userRole: string;
  isActive: boolean;
  memberRole: 'owner' | 'member' | string;
}

export interface ChatThread {
  id: string;
  kind: 'direct' | 'group';
  title: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  members: ChatMemberInfo[];
  memberCount: number;
  peerUser: ChatMemberInfo | null;
  lastMessage: {
    id: string;
    senderId: string;
    senderName: string;
    kind: string;
    body: string;
    previewText: string;
    createdAt: string;
  } | null;
  unreadCount: number;
  myRole: 'owner' | 'member' | string;
}

export interface ChatReportSummaryCard {
  label: string;
  value: string;
  tone?: 'default' | 'positive' | 'negative' | 'accent';
}

export interface ChatReportAttachment {
  attachmentType: 'report';
  reportType: ChatReportType;
  title: string;
  subtitle?: string;
  companyName?: string;
  generatedAt?: string;
  shamsiDate?: string;
  currency?: string;
  landscape?: boolean;
  summaryCards: ChatReportSummaryCard[];
  metaPairs?: { label: string; value: string | number }[];
  columns: ExportColumn[];
  rows: Record<string, string | number | null | undefined>[];
  totalsRow?: Record<string, string | number | null | undefined>;
  footerNote?: string;
}

export interface ChatFileAttachment {
  attachmentType: 'file';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
  requiresFetch?: boolean;
}

export type ChatAttachment = ChatReportAttachment | ChatFileAttachment | null;

export interface ChatMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  kind: 'text' | 'file' | 'report' | 'system';
  body: string;
  attachment: ChatAttachment;
  createdAt: string;
}

export type ChatReportType =
  | 'balance_sheet'
  | 'profit_loss'
  | 'trial_balance'
  | 'debtors_creditors'
  | 'inventory'
  | 'contact_statement'
  | 'cheques_ras'
  | 'dispatch'
  | 'invoice';

export interface ChatReportCatalogItem {
  id: ChatReportType;
  title: string;
  description: string;
  needsEntity?: 'contact' | 'dispatch' | 'invoice';
}

export const CHAT_REPORT_CATALOG: ChatReportCatalogItem[] = [
  {
    id: 'debtors_creditors',
    title: 'لیست بدهکاران و بستانکاران',
    description: 'مرتب‌شده از بیشترین بدهکار تا بیشترین بستانکار',
  },
  {
    id: 'balance_sheet',
    title: 'ترازنامه استاندارد',
    description: 'خلاصه دارایی‌ها، بدهی‌ها و حقوق مالکانه',
  },
  {
    id: 'profit_loss',
    title: 'صورت سود و زیان',
    description: 'فروش خالص، بهای تمام‌شده، هزینه‌ها و سود خالص',
  },
  {
    id: 'trial_balance',
    title: 'تراز آزمایشی ۴ ستونی',
    description: 'گردش و مانده حساب‌های کل و معین',
  },
  {
    id: 'contact_statement',
    title: 'صورتحساب / کاردکس شخص',
    description: 'ریز فاکتورها، دریافت/پرداخت و مانده یک شخص',
    needsEntity: 'contact',
  },
  {
    id: 'inventory',
    title: 'موجودی کالا و انبار',
    description: 'مانده تعدادی و ارزش ریالی کالاها',
  },
  {
    id: 'cheques_ras',
    title: 'دفتر چک و رأس‌گیری',
    description: 'وضعیت چک‌های جاری دریافتنی/پرداختنی و تاریخ رأس',
  },
  {
    id: 'dispatch',
    title: 'حواله فروش / بیجک انبار',
    description: 'اقلام، تعداد طاقه، وزن و بارکدهای الصاق‌شده (با فی یا بدون فی)',
    needsEntity: 'dispatch',
  },
  {
    id: 'invoice',
    title: 'فاکتور خرید / فروش',
    description: 'جزئیات کامل فاکتور، تخفیف، مالیات و مبلغ نهایی',
    needsEntity: 'invoice',
  },
];

export interface AccountingSnapshotForChat {
  settings: CompanySettings;
  chartOfAccounts: AccountCategory[];
  vouchers: JournalVoucher[];
  invoices: Invoice[];
  expenses: Expense[];
  contacts: Contact[];
  bankAccounts: BankAccount[];
  products: Product[];
  cheques: ChequeRecord[];
  financialTransactions: FinancialTransaction[];
  dispatchOrders: DispatchOrder[];
}

export function buildChatReportAttachment(
  type: ChatReportType,
  data: AccountingSnapshotForChat,
  options?: { entityId?: string; hidePrices?: boolean }
): ChatReportAttachment | null {
  const companyName = data.settings.companyName || 'حسابداری مِه';
  const currency = data.settings.currency || 'ریال';
  const shamsiDate = getCurrentShamsiDate();
  const generatedAt = new Date().toISOString();

  if (type === 'debtors_creditors') {
    const rowsRaw = data.contacts
      .map((c) => {
        const res = calculateContactCardex(
          c,
          data.invoices,
          data.vouchers,
          data.expenses,
          data.financialTransactions,
          data.cheques
        );
        const signed =
          res.finalBalanceType === 'بدهکار'
            ? res.finalBalance
            : res.finalBalanceType === 'بستانکار'
            ? -res.finalBalance
            : 0;
        return {
          code: c.code,
          name: c.name,
          phone: c.mobile || c.phone || '—',
          totalDebit: res.totalDebit,
          totalCredit: res.totalCredit,
          signed,
          absBal: Math.abs(signed),
          status:
            signed > 0 ? 'بدهکار' : signed < 0 ? 'بستانکار' : 'تسویه',
        };
      })
      .filter((r) => r.absBal > 0 || r.totalDebit > 0 || r.totalCredit > 0)
      .sort((a, b) => b.signed - a.signed);

    const totalDebtors = rowsRaw.filter((r) => r.signed > 0).reduce((s, r) => s + r.signed, 0);
    const totalCreditors = rowsRaw.filter((r) => r.signed < 0).reduce((s, r) => s + Math.abs(r.signed), 0);

    return {
      attachmentType: 'report',
      reportType: type,
      title: 'گزارش بدهکاران و بستانکاران',
      subtitle: 'مرتب‌شده از بیشترین بدهکار تا بیشترین بستانکار',
      companyName,
      generatedAt,
      shamsiDate,
      currency,
      landscape: true,
      summaryCards: [
        { label: 'جمع مطالبات (بدهکاران)', value: formatCurrency(totalDebtors, currency), tone: 'positive' },
        { label: 'جمع بدهی‌ها (بستانکاران)', value: formatCurrency(totalCreditors, currency), tone: 'negative' },
        {
          label: 'خالص وضعیت',
          value: formatCurrency(Math.abs(totalDebtors - totalCreditors), currency),
          tone: 'accent',
        },
        { label: 'تعداد اشخاص', value: String(rowsRaw.length) },
      ],
      columns: [
        { header: 'ردیف', key: 'idx', align: 'center', format: 'number' },
        { header: 'کد', key: 'code', align: 'center' },
        { header: 'نام شخص / طرف‌حساب', key: 'name', align: 'right' },
        { header: 'تماس', key: 'phone', align: 'center' },
        { header: 'جمع بدهکار', key: 'totalDebit', align: 'left', format: 'number' },
        { header: 'جمع بستانکار', key: 'totalCredit', align: 'left', format: 'number' },
        { header: 'مانده', key: 'absBal', align: 'left', format: 'number' },
        { header: 'تشخیص', key: 'status', align: 'center' },
      ],
      rows: rowsRaw.map((r, i) => ({
        idx: i + 1,
        code: r.code,
        name: r.name,
        phone: r.phone,
        totalDebit: r.totalDebit,
        totalCredit: r.totalCredit,
        absBal: r.absBal,
        status: r.status,
      })),
      totalsRow: {
        name: 'جمع کل',
        totalDebit: rowsRaw.reduce((s, r) => s + r.totalDebit, 0),
        totalCredit: rowsRaw.reduce((s, r) => s + r.totalCredit, 0),
      },
    };
  }

  if (type === 'profit_loss') {
    const pl = calculateProfitAndLoss(
      data.invoices,
      data.expenses,
      data.products,
      data.vouchers,
      data.chartOfAccounts
    );
    const rows: Record<string, string | number>[] = [
      { title: 'فروش ناخالص کالا', group: 'درآمد', amount: pl.grossSales },
      { title: 'برگشت از فروش', group: 'کسورات فروش', amount: -pl.salesReturns },
      { title: 'تخفیفات فروش', group: 'کسورات فروش', amount: -pl.salesDiscounts },
      { title: 'فروش خالص', group: 'جمع', amount: pl.netSales },
      { title: 'بهای تمام‌شده کالای فروش‌رفته', group: 'بهای تمام‌شده', amount: -pl.cogs },
    ];
    if (pl.inventoryAdjustmentNet !== 0) {
      rows.push({
        title: 'تعدیل اضافه/کسری انبارگردانی',
        group: 'بهای تمام‌شده',
        amount: pl.inventoryAdjustmentNet,
      });
    }
    rows.push({ title: 'سود (زیان) ناخالص', group: 'جمع', amount: pl.grossProfit });
    pl.expenseDetails.forEach((exp) => {
      rows.push({
        title: exp.category,
        group: 'هزینه‌های عملیاتی',
        amount: -exp.amount,
      });
    });
    rows.push({ title: 'جمع هزینه‌های عملیاتی', group: 'جمع', amount: -pl.totalOperatingExpenses });
    rows.push({ title: 'سود (زیان) عملیاتی', group: 'جمع', amount: pl.operatingProfit });
    if (pl.otherIncome !== 0) {
      rows.push({ title: 'سایر درآمدها', group: 'غیرعملیاتی', amount: pl.otherIncome });
    }
    if (pl.financialAndNonOpExpenses !== 0) {
      rows.push({
        title: 'هزینه‌های مالی و غیرعملیاتی',
        group: 'غیرعملیاتی',
        amount: -pl.financialAndNonOpExpenses,
      });
    }
    rows.push({ title: 'سود (زیان) خالص دوره', group: 'نهایی', amount: pl.netProfit });

    return {
      attachmentType: 'report',
      reportType: type,
      title: 'صورت سود و زیان استاندارد',
      subtitle: pl.source === 'ledger' ? 'محاسبه‌شده مستقیم از دفتر کل' : 'محاسبه عملیاتی',
      companyName,
      generatedAt,
      shamsiDate,
      currency,
      summaryCards: [
        { label: 'فروش خالص', value: formatCurrency(pl.netSales, currency), tone: 'accent' },
        { label: 'سود ناخالص', value: formatCurrency(pl.grossProfit, currency) },
        { label: 'هزینه‌های عملیاتی', value: formatCurrency(pl.totalOperatingExpenses, currency), tone: 'negative' },
        {
          label: pl.netProfit >= 0 ? 'سود خالص' : 'زیان خالص',
          value: formatCurrency(Math.abs(pl.netProfit), currency),
          tone: pl.netProfit >= 0 ? 'positive' : 'negative',
        },
      ],
      columns: [
        { header: 'سرفصل', key: 'title', align: 'right' },
        { header: 'طبقه‌بندی', key: 'group', align: 'center' },
        { header: `مبلغ (${currency})`, key: 'amount', align: 'left', format: 'number' },
      ],
      rows,
    };
  }

  if (type === 'trial_balance') {
    const tb = calculateTrialBalance(data.chartOfAccounts, data.vouchers);
    const activeItems = tb.items.filter(
      (i) =>
        (i.level === 'moein' || i.level === 'tafsili') &&
        (i.turnoverDebit > 0 || i.turnoverCredit > 0)
    );
    return {
      attachmentType: 'report',
      reportType: type,
      title: 'تراز آزمایشی ۴ ستونی',
      subtitle: tb.isBalanced ? 'تراز کامل (بدهکار = بستانکار)' : 'دارای اختلاف تراز',
      companyName,
      generatedAt,
      shamsiDate,
      currency,
      landscape: true,
      summaryCards: [
        { label: 'گردش بدهکار', value: formatCurrency(tb.totalTurnoverDebit, currency) },
        { label: 'گردش بستانکار', value: formatCurrency(tb.totalTurnoverCredit, currency) },
        { label: 'مانده بدهکار', value: formatCurrency(tb.totalFinalDebit, currency), tone: 'accent' },
        {
          label: 'وضعیت تراز',
          value: tb.isBalanced ? 'متوازن ✓' : 'نامتوازن',
          tone: tb.isBalanced ? 'positive' : 'negative',
        },
      ],
      columns: [
        { header: 'کد حساب', key: 'code', align: 'center' },
        { header: 'نام حساب', key: 'title', align: 'right' },
        { header: 'گردش بدهکار', key: 'tDeb', align: 'left', format: 'number' },
        { header: 'گردش بستانکار', key: 'tCrd', align: 'left', format: 'number' },
        { header: 'مانده بدهکار', key: 'fDeb', align: 'left', format: 'number' },
        { header: 'مانده بستانکار', key: 'fCrd', align: 'left', format: 'number' },
      ],
      rows: activeItems.map((it) => ({
        code: it.code,
        title: it.title,
        tDeb: it.turnoverDebit,
        tCrd: it.turnoverCredit,
        fDeb: it.finalDebit,
        fCrd: it.finalCredit,
      })),
      totalsRow: {
        title: 'جمع کل',
        tDeb: tb.totalTurnoverDebit,
        tCrd: tb.totalTurnoverCredit,
        fDeb: tb.totalFinalDebit,
        fCrd: tb.totalFinalCredit,
      },
    };
  }

  if (type === 'balance_sheet') {
    const tb = calculateTrialBalance(data.chartOfAccounts, data.vouchers);
    const pl = calculateProfitAndLoss(
      data.invoices,
      data.expenses,
      data.products,
      data.vouchers,
      data.chartOfAccounts
    );
    const groupAssets = tb.items.filter((i) => i.level === 'kol' && i.code.startsWith('1'));
    const groupLiabs = tb.items.filter(
      (i) => i.level === 'kol' && (i.code.startsWith('2') || i.code.startsWith('3'))
    );
    const groupEquity = tb.items.filter((i) => i.level === 'kol' && i.code.startsWith('4'));

    const assetsSum = groupAssets.reduce((s, i) => s + (i.finalDebit - i.finalCredit), 0);
    const liabsSum = groupLiabs.reduce((s, i) => s + (i.finalCredit - i.finalDebit), 0);
    const equitySum =
      groupEquity.reduce((s, i) => s + (i.finalCredit - i.finalDebit), 0) + pl.netProfit;

    const rows: Record<string, string | number>[] = [];
    groupAssets
      .filter((i) => Math.abs(i.finalDebit - i.finalCredit) > 0)
      .forEach((i) =>
        rows.push({
          section: 'دارایی‌ها',
          code: i.code,
          title: i.title,
          amount: i.finalDebit - i.finalCredit,
        })
      );
    groupLiabs
      .filter((i) => Math.abs(i.finalCredit - i.finalDebit) > 0)
      .forEach((i) =>
        rows.push({
          section: 'بدهی‌ها',
          code: i.code,
          title: i.title,
          amount: i.finalCredit - i.finalDebit,
        })
      );
    groupEquity
      .filter((i) => Math.abs(i.finalCredit - i.finalDebit) > 0)
      .forEach((i) =>
        rows.push({
          section: 'حقوق مالکانه',
          code: i.code,
          title: i.title,
          amount: i.finalCredit - i.finalDebit,
        })
      );
    rows.push({
      section: 'حقوق مالکانه',
      code: '—',
      title: 'سود (زیان) خالص دوره جاری',
      amount: pl.netProfit,
    });

    return {
      attachmentType: 'report',
      reportType: type,
      title: 'ترازنامه استاندارد',
      subtitle: 'به تفکیک دارایی‌ها، بدهی‌ها و حقوق مالکانه',
      companyName,
      generatedAt,
      shamsiDate,
      currency,
      summaryCards: [
        { label: 'جمع دارایی‌ها', value: formatCurrency(assetsSum, currency), tone: 'accent' },
        { label: 'جمع بدهی‌ها', value: formatCurrency(liabsSum, currency), tone: 'negative' },
        { label: 'حقوق مالکانه + سود', value: formatCurrency(equitySum, currency), tone: 'positive' },
        {
          label: 'اختلاف تراز',
          value: formatCurrency(Math.abs(assetsSum - (liabsSum + equitySum)), currency),
        },
      ],
      columns: [
        { header: 'گروه', key: 'section', align: 'center' },
        { header: 'کد کل', key: 'code', align: 'center' },
        { header: 'عنوان سرفصل', key: 'title', align: 'right' },
        { header: `مانده (${currency})`, key: 'amount', align: 'left', format: 'number' },
      ],
      rows,
    };
  }

  if (type === 'inventory') {
    const totalVal = data.products.reduce(
      (s, p) => s + (Number(p.stockQuantity) || 0) * (Number(p.buyPrice) || 0),
      0
    );
    const totalQty = data.products.reduce((s, p) => s + (Number(p.stockQuantity) || 0), 0);
    return {
      attachmentType: 'report',
      reportType: type,
      title: 'گزارش موجودی کالا و انبار',
      subtitle: `تعداد اقلام: ${data.products.length}`,
      companyName,
      generatedAt,
      shamsiDate,
      currency,
      landscape: true,
      summaryCards: [
        { label: 'تنوع کالا', value: String(data.products.length), tone: 'accent' },
        { label: 'جمع مقدار موجودی', value: totalQty.toLocaleString('en-US') },
        { label: 'ارزش تقریبی انبار', value: formatCurrency(totalVal, currency), tone: 'positive' },
      ],
      columns: [
        { header: 'کد', key: 'code', align: 'center' },
        { header: 'نام کالا / پارچه', key: 'title', align: 'right' },
        { header: 'واحد', key: 'unit', align: 'center' },
        { header: 'موجودی', key: 'qty', align: 'center', format: 'decimal' },
        { header: 'قیمت خرید', key: 'buy', align: 'left', format: 'number' },
        { header: 'قیمت فروش', key: 'sale', align: 'left', format: 'number' },
        { header: 'ارزش موجودی', key: 'val', align: 'left', format: 'number' },
      ],
      rows: data.products.map((p) => ({
        code: p.code,
        title: p.title,
        unit: p.unit,
        qty: Number(p.stockQuantity) || 0,
        buy: Number(p.buyPrice) || 0,
        sale: Number(p.salePrice) || 0,
        val: Math.round((Number(p.stockQuantity) || 0) * (Number(p.buyPrice) || 0)),
      })),
      totalsRow: {
        title: 'جمع کل',
        qty: totalQty,
        val: Math.round(totalVal),
      },
    };
  }

  if (type === 'contact_statement') {
    const contact =
      data.contacts.find((c) => c.id === options?.entityId) || data.contacts[0];
    if (!contact) return null;
    const cardex = calculateContactCardex(
      contact,
      data.invoices,
      data.vouchers,
      data.expenses,
      data.financialTransactions,
      data.cheques
    );
    return {
      attachmentType: 'report',
      reportType: type,
      title: `صورتحساب / کاردکس: ${contact.name}`,
      subtitle: `کد شخص: ${contact.code} | وضعیت: ${cardex.finalBalanceType}`,
      companyName,
      generatedAt,
      shamsiDate,
      currency,
      landscape: true,
      metaPairs: [
        { label: 'طرف‌حساب', value: contact.name },
        { label: 'تلفن', value: contact.mobile || contact.phone || '—' },
        { label: 'مانده نهایی', value: `${formatCurrency(cardex.finalBalance, currency)} (${cardex.finalBalanceType})` },
      ],
      summaryCards: [
        { label: 'جمع بدهکار', value: formatCurrency(cardex.totalDebit, currency) },
        { label: 'جمع بستانکار', value: formatCurrency(cardex.totalCredit, currency) },
        {
          label: `مانده (${cardex.finalBalanceType})`,
          value: formatCurrency(cardex.finalBalance, currency),
          tone:
            cardex.finalBalanceType === 'بدهکار'
              ? 'positive'
              : cardex.finalBalanceType === 'بستانکار'
              ? 'negative'
              : 'accent',
        },
      ],
      columns: [
        { header: 'تاریخ', key: 'date', align: 'center' },
        { header: 'نوع سند', key: 'docType', align: 'center' },
        { header: 'شماره', key: 'docNum', align: 'center' },
        { header: 'شرح', key: 'desc', align: 'right' },
        { header: 'بدهکار', key: 'debit', align: 'left', format: 'number' },
        { header: 'بستانکار', key: 'credit', align: 'left', format: 'number' },
        { header: 'مانده', key: 'bal', align: 'left', format: 'number' },
        { header: 'تشخیص', key: 'bType', align: 'center' },
      ],
      rows: cardex.rows.map((r) => ({
        date: r.date,
        docType: r.documentType,
        docNum: String(r.documentNumber),
        desc: r.description,
        debit: r.debit,
        credit: r.credit,
        bal: r.balance,
        bType: r.balanceType,
      })),
      totalsRow: {
        desc: 'جمع کل',
        debit: cardex.totalDebit,
        credit: cardex.totalCredit,
      },
    };
  }

  if (type === 'cheques_ras') {
    const activeCheques = data.cheques.filter(
      (c) => c.status === 'pending' || c.status === 'deposited'
    );
    const receivableActive = activeCheques.filter((c) => c.type === 'receive');
    const ras = calculateChequesRas(receivableActive, shamsiDate);
    const payableSum = activeCheques
      .filter((c) => c.type === 'payment')
      .reduce((s, c) => s + (Number(c.amount) || 0), 0);

    return {
      attachmentType: 'report',
      reportType: type,
      title: 'گزارش دفتر چک و رأس‌گیری',
      subtitle: `تاریخ مبدا رأس‌گیری: ${shamsiDate}`,
      companyName,
      generatedAt,
      shamsiDate,
      currency,
      landscape: true,
      summaryCards: [
        { label: 'چک‌های دریافتنی جاری', value: formatCurrency(ras.totalAmount, currency), tone: 'positive' },
        { label: 'تاریخ رأس دریافتنی‌ها', value: ras.rasDateShamsi || '—', tone: 'accent' },
        { label: 'چک‌های پرداختنی جاری', value: formatCurrency(payableSum, currency), tone: 'negative' },
        { label: 'تعداد چک کل', value: String(data.cheques.length) },
      ],
      columns: [
        { header: 'شماره چک', key: 'num', align: 'center' },
        { header: 'پشت‌نمره', key: 'back', align: 'center' },
        { header: 'نوع', key: 'type', align: 'center' },
        { header: 'طرف‌حساب', key: 'contact', align: 'right' },
        { header: 'بانک', key: 'bank', align: 'center' },
        { header: 'سررسید', key: 'due', align: 'center' },
        { header: 'مبلغ', key: 'amount', align: 'left', format: 'number' },
        { header: 'وضعیت', key: 'status', align: 'center' },
      ],
      rows: data.cheques.map((c) => ({
        num: c.chequeNumber,
        back: c.backNumber || '—',
        type: c.type === 'receive' ? 'دریافتی' : 'صادره',
        contact: c.contactName,
        bank: c.bankName,
        due: c.dueDate,
        amount: c.amount,
        status: getChequeStatusLabel(c.status, c.type),
      })),
    };
  }

  if (type === 'dispatch') {
    const dsp =
      data.dispatchOrders.find((d) => d.id === options?.entityId) ||
      data.dispatchOrders[0];
    if (!dsp) return null;
    const hidePrices = Boolean(options?.hidePrices);
    const totalWeight = dsp.scannedRolls.reduce((s, r) => s + (Number(r.weightKg) || 0), 0);
    const totalReq = dsp.lines.reduce((s, l) => s + (Number(l.requestedCount) || 0), 0);
    const pricedTotal = dsp.lines.reduce((s, l) => {
      const wt = l.actualWeightKg > 0 ? l.actualWeightKg : 0;
      const gross = Math.round(wt * (Number(l.unitPrice) || 0));
      const disc = Math.round((gross * (Number(l.discountPercent) || 0)) / 100);
      const after = Math.max(0, gross - disc);
      const tax = Math.round((after * (Number(l.taxPercent) || 0)) / 100);
      return s + after + tax;
    }, 0);

    const cols: ExportColumn[] = [
      { header: 'شرح پارچه', key: 'product', align: 'right' },
      { header: 'رنگ', key: 'color', align: 'center' },
      { header: 'درخواستی', key: 'req', align: 'center', format: 'number' },
      { header: 'الصاق‌شده', key: 'picked', align: 'center', format: 'number' },
      { header: 'وزن (kg)', key: 'wt', align: 'center', format: 'decimal' },
    ];
    if (!hidePrices) {
      cols.push({ header: `فی (${currency})`, key: 'price', align: 'left', format: 'number' });
      cols.push({ header: `مبلغ (${currency})`, key: 'total', align: 'left', format: 'number' });
    }

    const summaryCards: ChatReportSummaryCard[] = [
      { label: 'تعداد درخواستی', value: `${totalReq} طاقه` },
      { label: 'بارکدهای الصاق‌شده', value: `${dsp.scannedRolls.length} طاقه`, tone: 'accent' },
      { label: 'وزن کل', value: `${totalWeight.toFixed(2)} kg`, tone: 'positive' },
    ];
    if (!hidePrices && pricedTotal > 0) {
      summaryCards.push({ label: 'مبلغ تخمینی', value: formatCurrency(pricedTotal, currency) });
    }

    return {
      attachmentType: 'report',
      reportType: type,
      title: hidePrices
        ? `بیجک انبار (بدون فی) #${dsp.dispatchNumber}`
        : `حواله فروش #${dsp.dispatchNumber}`,
      subtitle: `${dsp.contactName} | تاریخ: ${dsp.date}`,
      companyName,
      generatedAt,
      shamsiDate,
      currency,
      landscape: !hidePrices,
      metaPairs: [
        { label: 'مشتری', value: dsp.contactName },
        { label: 'شماره حواله', value: `#${dsp.dispatchNumber}` },
        { label: 'تاریخ', value: dsp.date },
        { label: 'شماره فاکتور', value: dsp.finalInvoiceNumber ? `#${dsp.finalInvoiceNumber}` : 'در انتظار' },
      ],
      summaryCards,
      columns: cols,
      rows: dsp.lines.map((ln) => {
        const wt = ln.actualWeightKg > 0 ? Number(ln.actualWeightKg.toFixed(2)) : 0;
        const gross = Math.round(wt * (Number(ln.unitPrice) || 0));
        const disc = Math.round((gross * (Number(ln.discountPercent) || 0)) / 100);
        const after = Math.max(0, gross - disc);
        const tax = Math.round((after * (Number(ln.taxPercent) || 0)) / 100);
        return {
          product: ln.productTitle,
          color: ln.colorName || 'بدون قید',
          req: ln.requestedCount,
          picked: ln.actualCount,
          wt,
          ...(hidePrices ? {} : { price: Number(ln.unitPrice) || 0, total: after + tax }),
        };
      }),
      footerNote: dsp.notes || dsp.warehouseNotes || undefined,
    };
  }

  if (type === 'invoice') {
    const inv = data.invoices.find((i) => i.id === options?.entityId) || data.invoices[0];
    if (!inv) return null;
    const typeLabel =
      inv.type === 'sales'
        ? 'فاکتور فروش'
        : inv.type === 'purchase'
        ? 'فاکتور خرید'
        : inv.type === 'sales_return'
        ? 'مرجوعی فروش'
        : 'مرجوعی خرید';

    return {
      attachmentType: 'report',
      reportType: type,
      title: `${typeLabel} شماره #${inv.invoiceNumber}`,
      subtitle: `${inv.contactName} | تاریخ: ${inv.date}`,
      companyName,
      generatedAt,
      shamsiDate,
      currency,
      landscape: true,
      metaPairs: [
        { label: 'طرف‌حساب', value: inv.contactName },
        { label: 'تاریخ', value: inv.date },
        { label: 'حواله متصل', value: inv.dispatchNumber ? `#${inv.dispatchNumber}` : 'ندارد' },
      ],
      summaryCards: [
        { label: 'جمع ناخالص', value: formatCurrency(inv.subTotal, currency) },
        {
          label: 'تخفیفات',
          value: formatCurrency((inv.totalItemsDiscount || 0) + (inv.totalInvoiceDiscount || 0), currency),
        },
        { label: 'مالیات', value: formatCurrency(inv.totalTax || 0, currency) },
        { label: 'مبلغ نهایی', value: formatCurrency(inv.grandTotal, currency), tone: 'accent' },
      ],
      columns: [
        { header: 'شرح کالا', key: 'title', align: 'right' },
        { header: 'واحد', key: 'unit', align: 'center' },
        { header: 'مقدار', key: 'qty', align: 'center', format: 'decimal' },
        { header: 'فی', key: 'price', align: 'left', format: 'number' },
        { header: 'تخفیف', key: 'disc', align: 'left', format: 'number' },
        { header: 'مالیات', key: 'tax', align: 'left', format: 'number' },
        { header: 'جمع ردیف', key: 'total', align: 'left', format: 'number' },
      ],
      rows: inv.items.map((it) => ({
        title: it.productTitle,
        unit: it.unit,
        qty: it.quantity,
        price: it.unitPrice,
        disc: it.discountAmount,
        tax: it.taxAmount,
        total: it.totalPrice,
      })),
      footerNote: inv.notes || undefined,
    };
  }

  return null;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '۰ بایت';
  if (bytes < 1024) return `${bytes} بایت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
