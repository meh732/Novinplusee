import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import {
  calculateTrialBalance,
  calculateProfitAndLoss,
  calculateProductCardex,
  calculateBankCardex,
  calculateContactCardex,
} from '../../utils/financialCalculations';
import { calculateBalanceSheet } from '../../utils/yearEndClosing';
import { formatCurrency, getCurrentShamsiDate } from '../../utils/dateUtils';
import {
  exportStructuredExcel,
  exportStructuredPdf,
  type ExportColumn,
} from '../../utils/reportExportUtils';
import { WarehouseReportsTab } from '../warehouses/WarehouseReportsTab';
import { DebtorsCreditorsReport } from './DebtorsCreditorsReport';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import {
  TrendingUp,
  Printer,
  Scale,
  Layers,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  RefreshCw,
  RotateCcw,
  FileSpreadsheet,
  BookOpen,
  Users,
} from 'lucide-react';

export const FinancialReportsView: React.FC = () => {
  const {
    chartOfAccounts,
    vouchers,
    invoices,
    expenses,
    products,
    bankAccounts,
    contacts,
    financialTransactions,
    cheques,
    warehouseReceipts,
    dispatchOrders,
    settings,
    runSampleAccountingScenario,
    clearAllDataToZero,
  } = useAccounting();

  const [activeReportTab, setActiveReportTab] = useState<
    | 'debtors_creditors'
    | 'trial_balance'
    | 'profit_loss'
    | 'balance_sheet'
    | 'cardex_center'
    | 'audit_reconciliation'
  >('debtors_creditors');
  const [trialLevelFilter, setTrialLevelFilter] = useState<'all' | 'kol' | 'moein'>('all');
  const [hideZeroBalances, setHideZeroBalances] = useState(true);
  const [scenarioNotice, setScenarioNotice] = useState<string | null>(null);

  const trial = calculateTrialBalance(chartOfAccounts, vouchers);
  const pnl = calculateProfitAndLoss(invoices, expenses, products, vouchers, chartOfAccounts);
  const balanceSheet = calculateBalanceSheet(chartOfAccounts, vouchers, pnl.netProfit);

  // Filter trial balance items
  const filteredTrialItems = trial.items.filter((item) => {
    if (trialLevelFilter !== 'all' && item.level !== trialLevelFilter) return false;
    if (
      hideZeroBalances &&
      item.turnoverDebit === 0 &&
      item.turnoverCredit === 0 &&
      item.finalDebit === 0 &&
      item.finalCredit === 0
    ) {
      return false;
    }
    return true;
  });

  // Live Automated Audit Checks
  const unbalancedVouchers = vouchers.filter((v) => {
    const td = v.totalDebit ?? v.items.reduce((s, i) => s + i.debit, 0);
    const tc = v.totalCredit ?? v.items.reduce((s, i) => s + i.credit, 0);
    return td !== tc;
  });
  const productAudits = products.map((p) => {
    const cardex = calculateProductCardex(p, invoices);
    const openReceiptQty = warehouseReceipts.reduce((sum, rcp) => {
      if (rcp.status !== 'open' || rcp.entryType === 'opening') return sum;
      return (
        sum +
        (rcp.items || [])
          .filter((it) => it.productId === p.id)
          .reduce((s, it) => s + (Number(it.weightKg) || 0), 0)
      );
    }, 0);
    const unInvoicedDispatchQty = dispatchOrders.reduce((sum, ord) => {
      if (ord.status !== 'warehouse_finalized' || ord.finalInvoiceId) return sum;
      return (
        sum +
        (ord.lines || [])
          .filter((ln) => ln.productId === p.id)
          .reduce((s, ln) => s + (Number(ln.actualWeightKg || ln.requestedWeightKg) || 0), 0)
      );
    }, 0);
    const expectedStock = Number((cardex.currentStock + openReceiptQty - unInvoicedDispatchQty).toFixed(3));
    return {
      product: p,
      cardexStock: expectedStock,
      isMatched: Math.abs(p.stockQuantity - expectedStock) < 0.005,
      totalIn: Number((cardex.totalInQty + openReceiptQty).toFixed(3)),
      totalOut: Number((cardex.totalOutQty + unInvoicedDispatchQty).toFixed(3)),
    };
  });
  const bankAudits = bankAccounts.map((b) => {
    const cardex = calculateBankCardex(b, invoices, expenses, vouchers, financialTransactions, cheques);
    return {
      bank: b,
      cardexBalance: cardex.currentBalance,
      totalDebit: cardex.totalInflow,
      totalCredit: cardex.totalOutflow,
      rowCount: cardex.rows.length,
    };
  });
  const contactAudits = contacts.map((c) => {
    const cardex = calculateContactCardex(c, invoices, vouchers, expenses, financialTransactions, cheques);
    return {
      contact: c,
      finalBalance: cardex.finalBalance,
      finalBalanceType: cardex.finalBalanceType,
      totalDebit: cardex.totalDebit,
      totalCredit: cardex.totalCredit,
      rowCount: cardex.rows.length,
    };
  });

  const handleExportReportExcel = () => {
    if (activeReportTab === 'trial_balance') {
      const columns: ExportColumn[] = [
        { header: 'کد حساب', key: 'code', align: 'center', width: 12 },
        { header: 'شرح سرفصل حسابداری', key: 'title', align: 'right', width: 32 },
        { header: 'سطح', key: 'levelLabel', align: 'center', width: 10 },
        { header: `گردش بدهکار (${settings.currency})`, key: 'turnoverDebit', align: 'left', format: 'number', width: 18 },
        { header: `گردش بستانکار (${settings.currency})`, key: 'turnoverCredit', align: 'left', format: 'number', width: 18 },
        { header: `مانده بدهکار (${settings.currency})`, key: 'finalDebit', align: 'left', format: 'number', width: 18 },
        { header: `مانده بستانکار (${settings.currency})`, key: 'finalCredit', align: 'left', format: 'number', width: 18 },
      ];
      exportStructuredExcel('تراز-آزمایشی-۴-ستونی.xlsx', [
        {
          sheetName: 'تراز آزمایشی',
          companyName: settings.companyName,
          reportTitle: 'تراز آزمایشی ۴ ستونی گردش و مانده حساب‌ها',
          columns,
          rows: filteredTrialItems.map((i) => ({
            code: i.code,
            title: i.title,
            levelLabel: i.level === 'group' ? 'گروه' : i.level === 'kol' ? 'کل' : 'معین',
            turnoverDebit: i.turnoverDebit,
            turnoverCredit: i.turnoverCredit,
            finalDebit: i.finalDebit,
            finalCredit: i.finalCredit,
          })),
          totalsRow: {
            code: '',
            title: 'جمع کل تراز آزمایشی',
            levelLabel: '',
            turnoverDebit: trial.totalTurnoverDebit,
            turnoverCredit: trial.totalTurnoverCredit,
            finalDebit: trial.totalFinalDebit,
            finalCredit: trial.totalFinalCredit,
          },
          useStaticTotals: trialLevelFilter === 'all',
        },
      ]);
    } else if (activeReportTab === 'profit_loss') {
      const columns: ExportColumn[] = [
        { header: 'شرح سرفصل سود و زیان', key: 'title', align: 'right', width: 42 },
        { header: `مبلغ جزئی (${settings.currency})`, key: 'subAmount', align: 'left', format: 'number', width: 20 },
        { header: `مبلغ کل (${settings.currency})`, key: 'mainAmount', align: 'left', format: 'number', width: 20 },
      ];
      const rows: Record<string, string | number>[] = [
        { title: 'درآمد ناخالص فروش کالا و خدمات', subAmount: '', mainAmount: pnl.grossSales },
        { title: 'کسر می‌شود: برگشت از فروش', subAmount: -pnl.salesReturns, mainAmount: '' },
        { title: 'کسر می‌شود: تخفیفات فروش', subAmount: -pnl.salesDiscounts, mainAmount: '' },
        { title: 'فروش خالص دوره', subAmount: '', mainAmount: pnl.netSales },
        { title: 'کسر می‌شود: بهای تمام‌شده کالای فروش‌رفته (COGS)', subAmount: '', mainAmount: -pnl.cogs },
        ...(pnl.inventoryAdjustmentNet !== 0
          ? [{ title: 'تعدیلات انبارگردانی (مازاد/کسری)', subAmount: '', mainAmount: pnl.inventoryAdjustmentNet }]
          : []),
        { title: 'سود (زیان) ناخالص عملیاتی', subAmount: '', mainAmount: pnl.grossProfit },
        { title: 'جمع هزینه‌های عملیاتی و اداری', subAmount: '', mainAmount: -pnl.totalOperatingExpenses },
        ...pnl.expenseDetails.map((e) => ({ title: `• ${e.category}`, subAmount: e.amount, mainAmount: '' })),
      ];
      exportStructuredExcel('صورت-سود-و-زیان.xlsx', [
        {
          sheetName: 'صورت سود و زیان',
          companyName: settings.companyName,
          reportTitle: 'صورت سود و زیان عملکرد مالی دوره‌ای',
          columns,
          rows,
          totalsRow: { title: 'سود (زیان) خالص دوره مالی', subAmount: '', mainAmount: pnl.netProfit },
          useStaticTotals: true,
        },
      ]);
    } else if (activeReportTab === 'balance_sheet') {
      const assetRows = [
        ...balanceSheet.currentAssets.map((i) => ({ section: 'دارایی جاری', code: i.code, title: i.title, amount: i.amount })),
        ...balanceSheet.nonCurrentAssets.map((i) => ({ section: 'دارایی غیرجاری', code: i.code, title: i.title, amount: i.amount })),
      ];
      const liabEqRows = [
        ...balanceSheet.currentLiabilities.map((i) => ({ section: 'بدهی جاری', code: i.code, title: i.title, amount: i.amount })),
        ...balanceSheet.nonCurrentLiabilities.map((i) => ({ section: 'بدهی غیرجاری', code: i.code, title: i.title, amount: i.amount })),
        ...balanceSheet.equityItems.map((i) => ({ section: 'حقوق مالکانه', code: i.code, title: i.title, amount: i.amount })),
        ...(Math.abs(balanceSheet.currentPeriodNetProfit) >= 1
          ? [{ section: 'حقوق مالکانه', code: '80101', title: 'سود (زیان) خالص دوره جاری', amount: balanceSheet.currentPeriodNetProfit }]
          : []),
      ];
      exportStructuredExcel('ترازنامه-استاندارد-ایران.xlsx', [
        {
          sheetName: 'دارایی‌ها',
          companyName: settings.companyName,
          reportTitle: 'ترازنامه استاندارد ایران — دارایی‌های جاری و غیرجاری',
          columns: [
            { header: 'بخش', key: 'section', align: 'center', width: 16 },
            { header: 'کد حساب', key: 'code', align: 'center', width: 12 },
            { header: 'عنوان دارایی', key: 'title', align: 'right', width: 32 },
            { header: `مانده (${settings.currency})`, key: 'amount', align: 'left', format: 'number', width: 20 },
          ],
          rows: assetRows,
          totalsRow: { section: '', code: '', title: 'جمع کل دارایی‌ها', amount: balanceSheet.totalAssets },
        },
        {
          sheetName: 'بدهی‌ها و حقوق مالکانه',
          companyName: settings.companyName,
          reportTitle: 'ترازنامه استاندارد ایران — بدهی‌ها و حقوق مالکانه',
          columns: [
            { header: 'بخش', key: 'section', align: 'center', width: 16 },
            { header: 'کد حساب', key: 'code', align: 'center', width: 12 },
            { header: 'عنوان بدهی / حقوق مالکانه', key: 'title', align: 'right', width: 32 },
            { header: `مانده (${settings.currency})`, key: 'amount', align: 'left', format: 'number', width: 20 },
          ],
          rows: liabEqRows,
          totalsRow: {
            section: '',
            code: '',
            title: 'جمع کل بدهی‌ها و حقوق مالکانه',
            amount: balanceSheet.totalLiabilitiesAndEquity,
          },
        },
      ]);
    } else if (activeReportTab === 'audit_reconciliation') {
      exportStructuredExcel('گزارش-مغایرت-گیری-جامع.xlsx', [
        {
          sheetName: 'تطابق کالا و کاردکس',
          companyName: settings.companyName,
          reportTitle: 'کنترل تطابق موجودی کالا و کاردکس انبار',
          columns: [
            { header: 'کد کالا', key: 'code', align: 'center', width: 12 },
            { header: 'نام کالا', key: 'title', align: 'right', width: 28 },
            { header: 'موجودی سیستم', key: 'stock', align: 'left', format: 'decimal', width: 14 },
            { header: 'مانده کاردکس', key: 'cardex', align: 'left', format: 'decimal', width: 14 },
            { header: 'وضعیت', key: 'status', align: 'center', width: 14 },
          ],
          rows: productAudits.map((pa) => ({
            code: pa.product.code,
            title: pa.product.title || pa.product.name || '',
            stock: pa.product.stockQuantity,
            cardex: pa.cardexStock,
            status: pa.isMatched ? 'منطبق' : 'مغایرت',
          })),
        },
        {
          sheetName: 'مانده اشخاص',
          companyName: settings.companyName,
          reportTitle: 'خلاصه حساب مشتریان و تامین‌کنندگان',
          columns: [
            { header: 'نام شخص', key: 'name', align: 'right', width: 26 },
            { header: 'گردش بدهکار', key: 'debit', align: 'left', format: 'number', width: 16 },
            { header: 'گردش بستانکار', key: 'credit', align: 'left', format: 'number', width: 16 },
            { header: 'مانده نهایی', key: 'balance', align: 'left', format: 'number', width: 16 },
            { header: 'تشخیص', key: 'type', align: 'center', width: 11 },
          ],
          rows: contactAudits.map((ca) => ({
            name: ca.contact.name,
            debit: ca.totalDebit,
            credit: ca.totalCredit,
            balance: ca.finalBalance,
            type: ca.finalBalanceType,
          })),
        },
        {
          sheetName: 'مانده بانک و صندوق',
          companyName: settings.companyName,
          reportTitle: 'خلاصه گردش و موجودی بانک‌ها و صندوق‌ها',
          columns: [
            { header: 'عنوان حساب', key: 'title', align: 'right', width: 28 },
            { header: 'جمع واریز', key: 'inflow', align: 'left', format: 'number', width: 16 },
            { header: 'جمع برداشت', key: 'outflow', align: 'left', format: 'number', width: 16 },
            { header: 'موجودی قطعی', key: 'balance', align: 'left', format: 'number', width: 18 },
          ],
          rows: bankAudits.map((ba) => ({
            title: ba.bank.title,
            inflow: ba.totalDebit,
            outflow: ba.totalCredit,
            balance: ba.cardexBalance,
          })),
        },
      ]);
    }
  };

  const handleExportReportPdf = () => {
    if (activeReportTab === 'trial_balance') {
      exportStructuredPdf({
        companyName: settings.companyName,
        reportTitle: 'تراز آزمایشی ۴ ستونی گردش و مانده حساب‌ها',
        landscape: true,
        columns: [
          { header: 'کد حساب', key: 'code', align: 'center', width: 12 },
          { header: 'شرح سرفصل حسابداری', key: 'title', align: 'right', width: 32 },
          { header: 'سطح', key: 'levelLabel', align: 'center', width: 10 },
          { header: `گردش بدهکار (${settings.currency})`, key: 'turnoverDebit', align: 'left', format: 'number' },
          { header: `گردش بستانکار (${settings.currency})`, key: 'turnoverCredit', align: 'left', format: 'number' },
          { header: `مانده بدهکار (${settings.currency})`, key: 'finalDebit', align: 'left', format: 'number' },
          { header: `مانده بستانکار (${settings.currency})`, key: 'finalCredit', align: 'left', format: 'number' },
        ],
        rows: filteredTrialItems.map((i) => ({
          code: i.code,
          title: i.title,
          levelLabel: i.level === 'group' ? 'گروه' : i.level === 'kol' ? 'کل' : 'معین',
          turnoverDebit: i.turnoverDebit,
          turnoverCredit: i.turnoverCredit,
          finalDebit: i.finalDebit,
          finalCredit: i.finalCredit,
        })),
        totalsRow: {
          code: '',
          title: 'جمع کل تراز آزمایشی',
          levelLabel: '',
          turnoverDebit: trial.totalTurnoverDebit,
          turnoverCredit: trial.totalTurnoverCredit,
          finalDebit: trial.totalFinalDebit,
          finalCredit: trial.totalFinalCredit,
        },
        signatures: ['حسابدار مسئول', 'مدیریت مالی'],
      });
    } else {
      window.print();
    }
  };

  return (
    <div className="space-y-3 animate-in fade-in duration-150">
      {/* Compact Single-Row Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 no-print">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h1 className="text-base sm:text-lg font-bold text-[#171717] tracking-tight">
            گزارش‌های مالی، کاردکس و ترازنامه
          </h1>
          <span className="text-[11px] text-[#8A8A82] hidden xl:inline">
            تراز ۴ ستونی · سود و زیان · کاردکس کالا و انبار · صورتحساب اشخاص و بانک‌ها
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeReportTab !== 'cardex_center' && (
            <>
              <button
                type="button"
                onClick={handleExportReportExcel}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold transition"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>خروجی اکسل (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={handleExportReportPdf}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#FBFBF9] text-[#171717] border border-[#D4D4CC] rounded-lg text-xs font-semibold transition"
              >
                <Printer className="w-3.5 h-3.5 text-[#0F5C52]" />
                <span>چاپ / PDF رسمی</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              runSampleAccountingScenario();
              setScenarioNotice('چرخه کامل حسابداری (کالا، خرید، فروش، انبارگردانی، دریافت/پرداخت، هزینه و اسناد) با موفقیت بازنشانی و بارگذاری شد.');
              setTimeout(() => setScenarioNotice(null), 5000);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#FBFBF9] text-[#5C5C57] border border-[#E5E5DF] rounded-lg text-xs font-medium transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>داده نمونه</span>
          </button>
        </div>
      </div>

      {scenarioNotice && (
        <div className="p-2.5 bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] rounded-xl text-xs font-semibold flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4 text-[#0F5C52] shrink-0" />
          <span>{scenarioNotice}</span>
        </div>
      )}

      {/* Tabs & Controls */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] p-2.5 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="inline-flex items-center p-0.5 bg-[#EFEFEA] rounded-lg gap-0.5 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setActiveReportTab('debtors_creditors')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                activeReportTab === 'debtors_creditors'
                  ? 'bg-white text-[#171717] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <Users className={`w-3.5 h-3.5 ${activeReportTab === 'debtors_creditors' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
              <span>بدهکاران و بستانکاران</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveReportTab('trial_balance')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                activeReportTab === 'trial_balance'
                  ? 'bg-white text-[#171717] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <Scale className={`w-3.5 h-3.5 ${activeReportTab === 'trial_balance' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
              <span>تراز آزمایشی</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveReportTab('profit_loss')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                activeReportTab === 'profit_loss'
                  ? 'bg-white text-[#171717] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <TrendingUp className={`w-3.5 h-3.5 ${activeReportTab === 'profit_loss' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
              <span>سود و زیان</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveReportTab('balance_sheet')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                activeReportTab === 'balance_sheet'
                  ? 'bg-white text-[#171717] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <Layers className={`w-3.5 h-3.5 ${activeReportTab === 'balance_sheet' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
              <span>ترازنامه</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveReportTab('cardex_center')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                activeReportTab === 'cardex_center'
                  ? 'bg-white text-[#171717] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <BookOpen className={`w-3.5 h-3.5 ${activeReportTab === 'cardex_center' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
              <span>کاردکس انبار، اشخاص و بانک‌ها</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveReportTab('audit_reconciliation')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                activeReportTab === 'audit_reconciliation'
                  ? 'bg-white text-[#171717] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <ShieldCheck className={`w-3.5 h-3.5 ${activeReportTab === 'audit_reconciliation' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
              <span>کنترل مغایرت</span>
            </button>
          </div>

          {activeReportTab === 'trial_balance' && (
            <div className="flex items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5">
                <label className="text-[#5C5C57] font-medium">سطح:</label>
                <select
                  value={trialLevelFilter}
                  onChange={(e) => setTrialLevelFilter(e.target.value as any)}
                  className="bg-[#FBFBF9] border border-[#D4D4CC] rounded-lg px-2 py-1 text-xs outline-none"
                >
                  <option value="all">همه سطوح (کل و معین)</option>
                  <option value="kol">سطح کل</option>
                  <option value="moein">سطح معین</option>
                </select>
              </div>

              <label className="flex items-center gap-1.5 cursor-pointer text-[#5C5C57]">
                <input
                  type="checkbox"
                  checked={hideZeroBalances}
                  onChange={(e) => setHideZeroBalances(e.target.checked)}
                  className="rounded border-[#D4D4CC] text-[#0F5C52] focus:ring-[#0F5C52]"
                />
                <span>فقط حساب‌های دارای گردش</span>
              </label>
            </div>
          )}
        </div>
      </div>

      {/* 0. Debtors & Creditors Report (لیست بدهکاران و بستانکاران) */}
      {activeReportTab === 'debtors_creditors' ? (
        <DebtorsCreditorsReport />
      ) : activeReportTab === 'cardex_center' ? (
        <WarehouseReportsTab defaultSection="contact_statement" />
      ) : (
        /* Printable Report Content */
        <div className="bg-white rounded-xl border border-[#E5E5DF] p-3.5 sm:p-4 space-y-3">
        {/* Printable Header */}
        <div className="border-b border-slate-200 pb-3 flex items-center justify-between">
          <div>
            <div className="text-sm font-bold text-slate-800">{settings.companyName}</div>
            <div className="text-xs text-slate-500 mt-0.5">
              {activeReportTab === 'trial_balance'
                ? 'تراز آزمایشی چهار ستونی گردش و مانده حساب‌ها'
                : activeReportTab === 'profit_loss'
                ? 'صورت سود و زیان عملکرد مالی دوره‌ای'
                : activeReportTab === 'balance_sheet'
                ? 'خلاصه ترازنامه و وضعیت دارایی‌ها و بدهی‌ها'
                : 'گزارش ممیزی، تست سلامت و مغایرت‌گیری جامع انبار، بانک و اشخاص'}
            </div>
          </div>
          <div className="text-left text-xs text-slate-500 font-mono">
            <div>تاریخ گزارش: {getCurrentShamsiDate()}</div>
            <div>واحد پول: {settings.currency}</div>
          </div>
        </div>

        {/* 1. Trial Balance Table */}
        {activeReportTab === 'trial_balance' && (
          <div className="space-y-4">
            <PinchZoomReportWrapper contentMinWidth={780}>
              <table className="w-full text-right text-xs border border-slate-200">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th rowSpan={2} className="py-2 px-2.5 border-l border-slate-200 w-24 text-center font-mono">کد حساب</th>
                    <th rowSpan={2} className="py-2 px-2.5 border-l border-slate-200 min-w-[200px]">شرح سرفصل حسابداری</th>
                    <th rowSpan={2} className="py-2 px-2.5 border-l border-slate-200 w-20 text-center">سطح</th>
                    <th colSpan={2} className="py-1 px-2.5 border-l border-slate-200 text-center bg-slate-200/70">گردش عملیات دوره</th>
                    <th colSpan={2} className="py-1 px-2.5 text-center bg-slate-200/70">مانده نهایی پایان دوره</th>
                  </tr>
                  <tr className="border-t border-slate-200 bg-slate-50 text-[11px]">
                    <th className="py-1.5 px-2.5 border-l border-slate-200 text-left w-32">بدهکار</th>
                    <th className="py-1.5 px-2.5 border-l border-slate-200 text-left w-32">بستانکار</th>
                    <th className="py-1.5 px-2.5 border-l border-slate-200 text-left w-32">بدهکار</th>
                    <th className="py-1.5 px-2.5 text-left w-32">بستانکار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono">
                  {filteredTrialItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400 font-sans">
                        گردش حسابی برای نمایش در تراز یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    filteredTrialItems.map((item) => {
                      const isGroup = item.level === 'group';
                      const isKol = item.level === 'kol';
                      const rowBg = isGroup
                        ? 'bg-slate-100/80 font-bold text-slate-900'
                        : isKol
                        ? 'bg-slate-50/50 font-semibold text-slate-800'
                        : 'text-slate-700';

                      return (
                        <tr key={item.code} className={`${rowBg} hover:bg-indigo-50/20 transition`}>
                          <td className="py-1.5 px-2.5 border-l border-slate-200 text-center">{item.code}</td>
                          <td className="py-1.5 px-2.5 border-l border-slate-200 font-sans">
                            <span className={isKol ? 'pr-4' : item.level === 'moein' ? 'pr-8' : ''}>
                              {item.title}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 border-l border-slate-200 text-center font-sans text-[11px] text-slate-500">
                            {item.level === 'group' ? 'گروه' : item.level === 'kol' ? 'کل' : 'معین'}
                          </td>
                          <td className="py-1.5 px-2.5 border-l border-slate-200 text-left">
                            {item.turnoverDebit > 0 ? item.turnoverDebit.toLocaleString() : '-'}
                          </td>
                          <td className="py-1.5 px-2.5 border-l border-slate-200 text-left">
                            {item.turnoverCredit > 0 ? item.turnoverCredit.toLocaleString() : '-'}
                          </td>
                          <td className="py-1.5 px-2.5 border-l border-slate-200 text-left text-indigo-700">
                            {item.finalDebit > 0 ? item.finalDebit.toLocaleString() : '-'}
                          </td>
                          <td className="py-1.5 px-2.5 text-left text-emerald-700">
                            {item.finalCredit > 0 ? item.finalCredit.toLocaleString() : '-'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="bg-[#F2F2EE] text-[#171717] border-t-2 border-[#D4D4CC] font-mono font-bold text-xs tabular-nums">
                  <tr>
                    <td colSpan={3} className="py-2.5 px-3 text-right font-sans">
                      جمع کل تراز آزمایشی:
                    </td>
                    <td className="py-2.5 px-2.5 text-left border-l border-[#E5E5DF]">
                      {trial.totalTurnoverDebit.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-left border-l border-[#E5E5DF]">
                      {trial.totalTurnoverCredit.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-left border-l border-[#E5E5DF] text-[#171717]">
                      {trial.totalFinalDebit.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-left text-[#0F5C52]">
                      {trial.totalFinalCredit.toLocaleString()}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </PinchZoomReportWrapper>

            {/* Trial Status Footer */}
            <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div className="flex items-center gap-2">
                {trial.isBalanced ? (
                  <div className="flex items-center gap-1.5 text-emerald-700 font-bold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>تراز آزمایشی کاملاً متعادل و بدون مغایرت است. (اختلاف = ۰)</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-rose-700 font-bold">
                    <AlertCircle className="w-4 h-4 text-rose-600" />
                    <span>تراز دارای عدم تعادل است! لطفاً اسناد ناتراز را بازبینی فرمایید.</span>
                  </div>
                )}
              </div>
              <div className="text-slate-500 font-mono text-[11px]">
                تعداد کل اسناد موثر: {vouchers.length} سند مالی
              </div>
            </div>
          </div>
        )}

        {/* 2. Profit and Loss Report */}
        {activeReportTab === 'profit_loss' && (
          <div className="space-y-4">
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <PinchZoomReportWrapper contentMinWidth={640}>
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">شرح سرفصل سود و زیانی</th>
                    <th className="py-2.5 px-3 text-left w-48 font-mono">مبلغ جزئی ({settings.currency})</th>
                    <th className="py-2.5 px-3 text-left w-48 font-mono">مبلغ کل ({settings.currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {/* Revenue */}
                  <tr className="bg-slate-50/60 font-bold text-slate-800">
                    <td className="py-2 px-3">درآمد ناخالص حاصل از فروش کالا و خدمات</td>
                    <td className="py-2 px-3 text-left font-mono"></td>
                    <td className="py-2 px-3 text-left font-mono text-slate-900">
                      {pnl.grossSales.toLocaleString()}
                    </td>
                  </tr>
                  <tr className="text-slate-600">
                    <td className="py-1.5 px-3 pr-6">کسر می‌شود: برگشت از فروش</td>
                    <td className="py-1.5 px-3 text-left font-mono text-rose-600">
                      ({pnl.salesReturns.toLocaleString()})
                    </td>
                    <td></td>
                  </tr>
                  <tr className="text-slate-600">
                    <td className="py-1.5 px-3 pr-6">کسر می‌شود: تخفیفات اعطایی فروش</td>
                    <td className="py-1.5 px-3 text-left font-mono text-rose-600">
                      ({pnl.salesDiscounts.toLocaleString()})
                    </td>
                    <td></td>
                  </tr>
                  <tr className="bg-indigo-50/50 font-bold text-indigo-900 border-t border-b border-indigo-100">
                    <td className="py-2 px-3">فروش خالص دوره</td>
                    <td></td>
                    <td className="py-2 px-3 text-left font-mono">{pnl.netSales.toLocaleString()}</td>
                  </tr>

                  {/* COGS */}
                  <tr className="text-slate-700">
                    <td className="py-2 px-3">کسر می‌شود: بهای تمام شده کالای فروش رفته (COGS)</td>
                    <td></td>
                    <td className="py-2 px-3 text-left font-mono text-rose-600">
                      ({pnl.cogs.toLocaleString()})
                    </td>
                  </tr>

                  {/* Inventory Adjustments (Stocktaking Surplus/Deficit) */}
                  {pnl.inventoryAdjustmentNet !== 0 && (
                    <tr className="text-slate-700">
                      <td className="py-2 px-3">
                        {pnl.inventoryAdjustmentNet > 0
                          ? 'اضافه می‌شود: مازاد انبارگردانی (درآمد تعدیل موجودی انبار)'
                          : 'کسر می‌شود: کسری انبارگردانی (هزینه تعدیل موجودی انبار)'}
                      </td>
                      <td></td>
                      <td
                        className={`py-2 px-3 text-left font-mono ${
                          pnl.inventoryAdjustmentNet > 0 ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {pnl.inventoryAdjustmentNet > 0
                          ? `+${pnl.inventoryAdjustmentNet.toLocaleString()}`
                          : `(${Math.abs(pnl.inventoryAdjustmentNet).toLocaleString()})`}
                      </td>
                    </tr>
                  )}

                  {/* Gross Profit */}
                  <tr className="bg-emerald-50/60 font-bold text-emerald-900 border-t border-b border-emerald-100">
                    <td className="py-2.5 px-3">سود (زیان) ناخالص عملیاتی</td>
                    <td></td>
                    <td className="py-2.5 px-3 text-left font-mono text-sm">
                      {pnl.grossProfit.toLocaleString()}
                    </td>
                  </tr>

                  {/* Operating Expenses */}
                  <tr className="bg-slate-50/60 font-bold text-slate-800">
                    <td className="py-2 px-3">هزینه‌های عمومی، اداری و توزیع:</td>
                    <td></td>
                    <td className="py-2 px-3 text-left font-mono text-rose-600">
                      ({pnl.totalOperatingExpenses.toLocaleString()})
                    </td>
                  </tr>
                  {pnl.expenseDetails.map((exp, idx) => (
                    <tr key={idx} className="text-slate-600 text-[11px]">
                      <td className="py-1 px-3 pr-6">• {exp.category}</td>
                      <td className="py-1 px-3 text-left font-mono">{exp.amount.toLocaleString()}</td>
                      <td></td>
                    </tr>
                  ))}

                  {/* Operating Profit */}
                  <tr className="bg-[#FBFBF9] font-bold text-[#171717] border-t border-[#E5E5DF]">
                    <td className="py-2 px-3">سود (زیان) عملیاتی</td>
                    <td></td>
                    <td className="py-2 px-3 text-left font-mono tabular-nums">
                      {pnl.operatingProfit.toLocaleString()}
                    </td>
                  </tr>

                  {/* Non-Operating Income & Financial Expenses */}
                  {pnl.otherIncome > 0 && (
                    <tr className="text-slate-700">
                      <td className="py-1.5 px-3 pr-6">اضافه می‌شود: سایر درآمدهای غیرعملیاتی</td>
                      <td className="py-1.5 px-3 text-left font-mono text-emerald-700">
                        +{pnl.otherIncome.toLocaleString()}
                      </td>
                      <td></td>
                    </tr>
                  )}
                  {pnl.financialExpenses > 0 && (
                    <tr className="text-slate-700">
                      <td className="py-1.5 px-3 pr-6">کسر می‌شود: هزینه‌های مالی و بانکی</td>
                      <td className="py-1.5 px-3 text-left font-mono text-rose-600">
                        ({pnl.financialExpenses.toLocaleString()})
                      </td>
                      <td></td>
                    </tr>
                  )}

                  {/* Net Profit */}
                  <tr className="bg-[#ECF5F3] text-[#171717] border-t-2 border-[#0F5C52]/30 font-bold text-sm">
                    <td className="py-3 px-3">سود (زیان) خالص دوره مالی</td>
                    <td></td>
                    <td className={`py-3 px-3 text-left font-mono tabular-nums ${pnl.netProfit >= 0 ? 'text-[#0F5C52]' : 'text-[#B91C1C]'}`}>
                      {pnl.netProfit.toLocaleString()} {settings.currency}
                    </td>
                  </tr>
                </tbody>
              </table>
              </PinchZoomReportWrapper>
            </div>
          </div>
        )}

        {/* 3. Iranian Standard Balance Sheet */}
        {activeReportTab === 'balance_sheet' && (
          <div className="space-y-3">
            {/* Balance Sheet Equation Verification Banner */}
            <div
              className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                balanceSheet.isBalanced
                  ? 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0F5C52]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                {balanceSheet.isBalanced ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>معادله حسابداری کاملاً تراز است: دارایی‌ها = بدهی‌ها + حقوق مالکانه (اختلاف = ۰)</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>
                      عدم تراز ترازنامه! اختلاف: {formatCurrency(balanceSheet.difference, settings.currency)}
                    </span>
                  </>
                )}
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                دارایی: {balanceSheet.totalAssets.toLocaleString()} | بدهی و سرمایه: {balanceSheet.totalLiabilitiesAndEquity.toLocaleString()}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Right Side: Assets */}
              <div className="border border-[#E5E5DF] rounded-xl overflow-hidden flex flex-col">
                <div className="bg-[#FBFBF9] px-3.5 py-2.5 border-b border-[#EFEFEA] font-bold text-[#171717] text-xs flex items-center justify-between">
                  <span>دارایی‌ها (گروه ۱ و ۲)</span>
                  <span className="text-[#0F5C52] font-mono tabular-nums">
                    {formatCurrency(balanceSheet.totalAssets, settings.currency)}
                  </span>
                </div>
                <div className="p-3.5 space-y-3 text-xs flex-1">
                  {/* Current Assets */}
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold text-[#5C5C57] border-b border-[#EFEFEA] pb-1 flex justify-between">
                      <span>دارایی‌های جاری (گروه ۱)</span>
                      <span className="font-mono tabular-nums">{balanceSheet.totalCurrentAssets.toLocaleString()}</span>
                    </div>
                    {balanceSheet.currentAssets.length === 0 ? (
                      <div className="text-[11px] text-[#8A8A82] py-1">موردی ثبت نشده</div>
                    ) : (
                      balanceSheet.currentAssets.map((i) => (
                        <div key={i.code} className="flex justify-between py-1 border-b border-[#F7F7F5]">
                          <span className="text-[#3F3F3C]">
                            <span className="font-mono text-[10px] text-[#8A8A82] ml-1.5">{i.code}</span>
                            {i.title}
                          </span>
                          <span className={`font-mono font-semibold tabular-nums ${i.amount < 0 ? 'text-[#B91C1C]' : 'text-[#171717]'}`}>
                            {i.amount < 0 ? `(${Math.abs(i.amount).toLocaleString()})` : i.amount.toLocaleString()}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Non-Current Assets */}
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold text-[#5C5C57] border-b border-[#EFEFEA] pb-1 flex justify-between">
                      <span>دارایی‌های غیرجاری (گروه ۲)</span>
                      <span className="font-mono tabular-nums">{balanceSheet.totalNonCurrentAssets.toLocaleString()}</span>
                    </div>
                    {balanceSheet.nonCurrentAssets.length === 0 ? (
                      <div className="text-[11px] text-[#8A8A82] py-1">موردی ثبت نشده</div>
                    ) : (
                      balanceSheet.nonCurrentAssets.map((i) => (
                        <div key={i.code} className="flex justify-between py-1 border-b border-[#F7F7F5]">
                          <span className="text-[#3F3F3C]">
                            <span className="font-mono text-[10px] text-[#8A8A82] ml-1.5">{i.code}</span>
                            {i.title}
                          </span>
                          <span className={`font-mono font-semibold tabular-nums ${i.amount < 0 ? 'text-[#B91C1C]' : 'text-[#171717]'}`}>
                            {i.amount < 0 ? `(${Math.abs(i.amount).toLocaleString()})` : i.amount.toLocaleString()}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div className="bg-[#F2F2EE] px-3.5 py-2.5 border-t border-[#E5E5DF] font-bold text-xs flex justify-between">
                  <span>جمع کل دارایی‌ها</span>
                  <span className="font-mono tabular-nums text-[#171717]">
                    {formatCurrency(balanceSheet.totalAssets, settings.currency)}
                  </span>
                </div>
              </div>

              {/* Left Side: Liabilities & Equity */}
              <div className="border border-[#E5E5DF] rounded-xl overflow-hidden flex flex-col">
                <div className="bg-[#FBFBF9] px-3.5 py-2.5 border-b border-[#EFEFEA] font-bold text-[#171717] text-xs flex items-center justify-between">
                  <span>بدهی‌ها و حقوق مالکانه (گروه ۳ و ۴)</span>
                  <span className="text-[#0F5C52] font-mono tabular-nums">
                    {formatCurrency(balanceSheet.totalLiabilitiesAndEquity, settings.currency)}
                  </span>
                </div>
                <div className="p-3.5 space-y-3 text-xs flex-1">
                  {/* Current Liabilities */}
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold text-[#5C5C57] border-b border-[#EFEFEA] pb-1 flex justify-between">
                      <span>بدهی‌های جاری</span>
                      <span className="font-mono tabular-nums">{balanceSheet.totalCurrentLiabilities.toLocaleString()}</span>
                    </div>
                    {balanceSheet.currentLiabilities.length === 0 ? (
                      <div className="text-[11px] text-[#8A8A82] py-1">بدهی جاری ثبت نشده</div>
                    ) : (
                      balanceSheet.currentLiabilities.map((i) => (
                        <div key={i.code} className="flex justify-between py-1 border-b border-[#F7F7F5]">
                          <span className="text-[#3F3F3C]">
                            <span className="font-mono text-[10px] text-[#8A8A82] ml-1.5">{i.code}</span>
                            {i.title}
                          </span>
                          <span className={`font-mono font-semibold tabular-nums ${i.amount < 0 ? 'text-[#B91C1C]' : 'text-[#171717]'}`}>
                            {i.amount < 0 ? `(${Math.abs(i.amount).toLocaleString()})` : i.amount.toLocaleString()}
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Non-Current Liabilities */}
                  {balanceSheet.nonCurrentLiabilities.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold text-[#5C5C57] border-b border-[#EFEFEA] pb-1 flex justify-between">
                        <span>بدهی‌های غیرجاری</span>
                        <span className="font-mono tabular-nums">{balanceSheet.totalNonCurrentLiabilities.toLocaleString()}</span>
                      </div>
                      {balanceSheet.nonCurrentLiabilities.map((i) => (
                        <div key={i.code} className="flex justify-between py-1 border-b border-[#F7F7F5]">
                          <span className="text-[#3F3F3C]">
                            <span className="font-mono text-[10px] text-[#8A8A82] ml-1.5">{i.code}</span>
                            {i.title}
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-[#171717]">
                            {i.amount.toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Equity + Current Period Net Profit */}
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold text-[#5C5C57] border-b border-[#EFEFEA] pb-1 flex justify-between">
                      <span>حقوق مالکانه (گروه ۴)</span>
                      <span className="font-mono tabular-nums">{balanceSheet.totalEquity.toLocaleString()}</span>
                    </div>
                    {balanceSheet.equityItems.map((i) => (
                      <div key={i.code} className="flex justify-between py-1 border-b border-[#F7F7F5]">
                        <span className="text-[#3F3F3C]">
                          <span className="font-mono text-[10px] text-[#8A8A82] ml-1.5">{i.code}</span>
                          {i.title}
                        </span>
                        <span className={`font-mono font-semibold tabular-nums ${i.amount < 0 ? 'text-[#B91C1C]' : 'text-[#171717]'}`}>
                          {i.amount < 0 ? `(${Math.abs(i.amount).toLocaleString()})` : i.amount.toLocaleString()}
                        </span>
                      </div>
                    ))}
                    {Math.abs(balanceSheet.currentPeriodNetProfit) >= 1 && (
                      <div className="flex justify-between py-1.5 px-2 rounded-lg bg-[#ECF5F3]/70 font-bold">
                        <span className="text-[#0F5C52]">سود (زیان) خالص دوره جاری</span>
                        <span className={`font-mono tabular-nums ${balanceSheet.currentPeriodNetProfit >= 0 ? 'text-[#0F5C52]' : 'text-[#B91C1C]'}`}>
                          {balanceSheet.currentPeriodNetProfit < 0
                            ? `(${Math.abs(balanceSheet.currentPeriodNetProfit).toLocaleString()})`
                            : balanceSheet.currentPeriodNetProfit.toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="bg-[#F2F2EE] px-3.5 py-2.5 border-t border-[#E5E5DF] font-bold text-xs flex justify-between">
                  <span>جمع کل بدهی‌ها و حقوق مالکانه</span>
                  <span className="font-mono tabular-nums text-[#0F5C52]">
                    {formatCurrency(balanceSheet.totalLiabilitiesAndEquity, settings.currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 4. System Health & Comprehensive Audit / Reconciliation */}
        {activeReportTab === 'audit_reconciliation' && (
          <div className="space-y-5 text-xs">
            {/* Summary Banner */}
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-emerald-950 text-sm">
                    نتیجه تست خودکار یکپارچگی حسابداری، انبار، بانک و اشخاص
                  </div>
                  <div className="text-emerald-800 mt-0.5">
                    تمامی اسناد دوبل ({vouchers.length} سند)، کاردکس کالاها ({products.length} کالا)، کاردکس بانک‌ها ({bankAccounts.length} حساب) و صورتحساب اشخاص ({contacts.length} شخص) بررسی و راستی‌آزمایی شدند.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 no-print">
                <button
                  type="button"
                  onClick={() => {
                    clearAllDataToZero();
                    setScenarioNotice('کلیه اطلاعات پاک شد و سیستم آماده شروع از صفر مطلق است.');
                    setTimeout(() => setScenarioNotice(null), 4000);
                  }}
                  className="flex items-center gap-1 px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg font-bold transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>صفر کردن اطلاعات (شروع خام)</span>
                </button>
              </div>
            </div>

            {/* 4 Check Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="text-slate-500 mb-1">۱. تراز اسناد حسابداری دوبل</div>
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  {unbalancedVouchers.length === 0 && trial.isBalanced ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span className="text-emerald-700">۱۰۰٪ تراز ({vouchers.length} سند)</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-4 h-4 text-rose-600" />
                      <span className="text-rose-700">{unbalancedVouchers.length} سند ناتراز</span>
                    </>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="text-slate-500 mb-1">۲. تطابق انبار و کاردکس کالا</div>
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  {productAudits.every((pa) => pa.isMatched) ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span className="text-emerald-700">منطبق ({products.length} کالا)</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-4 h-4 text-rose-600" />
                      <span className="text-rose-700">دارای اختلاف کاردکس</span>
                    </>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="text-slate-500 mb-1">۳. نقدینگی بانک و صندوق</div>
                <div className="font-bold text-indigo-700 font-mono">
                  {formatCurrency(
                    bankAudits.reduce((s, b) => s + b.cardexBalance, 0),
                    settings.currency
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="text-slate-500 mb-1">۴. سود (زیان) خالص دوره</div>
                <div className={`font-bold font-mono ${pnl.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {formatCurrency(pnl.netProfit, settings.currency)}
                </div>
              </div>
            </div>

            {/* Detailed Audit Tables */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Inventory & Stocktaking Audit */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 px-3 py-2 font-bold text-slate-800">
                  وضعیت موجودی کالاها و تطابق با کاردکس انبار و انبارگردانی
                </div>
                <PinchZoomReportWrapper contentMinWidth={560}>
                  <table className="w-full text-right text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-1.5 px-2.5">نام کالا</th>
                        <th className="py-1.5 px-2.5 text-center">موجودی فعلی</th>
                        <th className="py-1.5 px-2.5 text-center">کاردکس</th>
                        <th className="py-1.5 px-2.5 text-center">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {productAudits.map((pa) => (
                        <tr key={pa.product.id}>
                          <td className="py-1.5 px-2.5 font-sans font-semibold text-slate-800">{pa.product.title || pa.product.name}</td>
                          <td className="py-1.5 px-2.5 text-center font-bold">{pa.product.stockQuantity}</td>
                          <td className="py-1.5 px-2.5 text-center">{pa.cardexStock}</td>
                          <td className="py-1.5 px-2.5 text-center font-sans">
                            {pa.isMatched ? (
                              <span className="text-emerald-700 font-bold">دقیق و منطبق</span>
                            ) : (
                              <span className="text-rose-600 font-bold">مغایرت</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </PinchZoomReportWrapper>
              </div>

              {/* Contacts & Customers Audit */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 px-3 py-2 font-bold text-slate-800">
                  گزارش وضعیت حساب مشتریان و تامین‌کنندگان (کاردکس اشخاص)
                </div>
                <PinchZoomReportWrapper contentMinWidth={600}>
                  <table className="w-full text-right text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-1.5 px-2.5">نام طرف حساب</th>
                        <th className="py-1.5 px-2.5 text-left">گردش بدهکار</th>
                        <th className="py-1.5 px-2.5 text-left">گردش بستانکار</th>
                        <th className="py-1.5 px-2.5 text-left">مانده نهایی</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {contactAudits.map((ca) => (
                        <tr key={ca.contact.id}>
                          <td className="py-1.5 px-2.5 font-sans font-semibold text-slate-800">{ca.contact.name}</td>
                          <td className="py-1.5 px-2.5 text-left text-rose-600">{ca.totalDebit.toLocaleString()}</td>
                          <td className="py-1.5 px-2.5 text-left text-emerald-600">{ca.totalCredit.toLocaleString()}</td>
                          <td className="py-1.5 px-2.5 text-left font-bold">
                            {ca.finalBalance.toLocaleString()} ({ca.finalBalanceType})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </PinchZoomReportWrapper>
              </div>
            </div>

            {/* Bank Accounts Audit */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-100 px-3 py-2 font-bold text-slate-800">
                گزارش گردش و مانده حساب‌های بانکی، صندوق و کارتخوان (کاردکس بانک)
              </div>
              <PinchZoomReportWrapper contentMinWidth={640}>
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-1.5 px-2.5">عنوان حساب / بانک</th>
                      <th className="py-1.5 px-2.5 text-left">جمع ورودی (بدهکار)</th>
                      <th className="py-1.5 px-2.5 text-left">جمع خروجی (بستانکار)</th>
                      <th className="py-1.5 px-2.5 text-left">موجودی قطعی کاردکس</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {bankAudits.map((ba) => (
                      <tr key={ba.bank.id}>
                        <td className="py-1.5 px-2.5 font-sans font-semibold text-slate-800">{ba.bank.title}</td>
                        <td className="py-1.5 px-2.5 text-left text-emerald-600">{ba.totalDebit.toLocaleString()}</td>
                        <td className="py-1.5 px-2.5 text-left text-rose-600">{ba.totalCredit.toLocaleString()}</td>
                        <td className="py-1.5 px-2.5 text-left font-bold text-indigo-700">
                          {ba.cardexBalance.toLocaleString()} {settings.currency}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </PinchZoomReportWrapper>
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
};
