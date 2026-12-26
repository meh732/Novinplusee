import React, { useMemo, useState } from 'react';
import {
  Users,
  Search,
  FileSpreadsheet,
  FileText,
  Send,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useAccounting } from '../../context/AccountingContext';
import { calculateContactCardex } from '../../utils/financialCalculations';
import {
  formatCurrency,
  getCurrentShamsiDate,
  toPersianDigits,
} from '../../utils/dateUtils';
import {
  exportStructuredExcel,
  exportStructuredPdf,
  type ExportColumn,
} from '../../utils/reportExportUtils';
import { dispatchDebtorsCreditorsToBots } from '../../utils/botBackupService';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';

type ReportMode = 'combined' | 'debtors' | 'creditors';

export const DebtorsCreditorsReport: React.FC = () => {
  const {
    contacts,
    invoices,
    vouchers,
    expenses,
    financialTransactions,
    cheques,
    settings,
  } = useAccounting();

  const [mode, setMode] = useState<ReportMode>('combined');
  const [searchQuery, setSearchQuery] = useState('');
  const [showZeroBalances, setShowZeroBalances] = useState(false);
  const [isSendingBot, setIsSendingBot] = useState(false);
  const [botFeedback, setBotFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const todayShamsi = getCurrentShamsiDate();

  // Compute exact line-by-line balance for every contact
  const allComputed = useMemo(() => {
    return contacts.map((contact) => {
      const cardex = calculateContactCardex(
        contact,
        invoices,
        vouchers,
        expenses,
        financialTransactions,
        cheques
      );
      // signedBalance > 0 => بدهکار (owes us / our receivable)
      // signedBalance < 0 => بستانکار (we owe them / our payable)
      const signedBalance = cardex.totalDebit - cardex.totalCredit;
      return {
        contact,
        totalDebit: cardex.totalDebit,
        totalCredit: cardex.totalCredit,
        signedBalance,
        absBalance: Math.abs(signedBalance),
        statusLabel:
          signedBalance > 0 ? 'بدهکار' : signedBalance < 0 ? 'بستانکار' : 'تسویه',
        rowCount: cardex.rows.length,
      };
    });
  }, [contacts, invoices, vouchers, expenses, financialTransactions, cheques]);

  const totals = useMemo(() => {
    const debtors = allComputed.filter((r) => r.signedBalance > 0);
    const creditors = allComputed.filter((r) => r.signedBalance < 0);
    const totalDebtors = debtors.reduce((s, r) => s + r.signedBalance, 0);
    const totalCreditors = creditors.reduce((s, r) => s + Math.abs(r.signedBalance), 0);
    return {
      debtorsCount: debtors.length,
      creditorsCount: creditors.length,
      totalDebtors,
      totalCreditors,
      netBalance: totalDebtors - totalCreditors,
    };
  }, [allComputed]);

  // Filter & strictly order:
  // combined: Highest Debtor (+max) -> ... -> 0 -> ... -> Highest Creditor (-max)
  // debtors: Highest Debtor (+max) -> Lowest Debtor
  // creditors: Highest Creditor (-max) -> Lowest Creditor
  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = allComputed.filter((item) => {
      if (mode === 'debtors' && item.signedBalance <= 0) return false;
      if (mode === 'creditors' && item.signedBalance >= 0) return false;
      if (mode === 'combined' && !showZeroBalances && item.signedBalance === 0) return false;

      if (q) {
        const hay = [
          item.contact.name,
          item.contact.companyName,
          item.contact.code,
          item.contact.phone,
          item.contact.mobile,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (mode === 'creditors') {
      // Highest creditor first (most negative -> least negative)
      list = [...list].sort((a, b) => a.signedBalance - b.signedBalance);
    } else {
      // Combined & debtors: Highest debtor (+max) down to highest creditor (-max)
      list = [...list].sort((a, b) => b.signedBalance - a.signedBalance);
    }

    return list;
  }, [allComputed, mode, searchQuery, showZeroBalances]);

  const visibleDebtorsSum = visibleRows
    .filter((r) => r.signedBalance > 0)
    .reduce((s, r) => s + r.signedBalance, 0);
  const visibleCreditorsSum = visibleRows
    .filter((r) => r.signedBalance < 0)
    .reduce((s, r) => s + Math.abs(r.signedBalance), 0);

  const modeTitle =
    mode === 'debtors'
      ? 'گزارش بدهکاران (مطالبات از مشتریان)'
      : mode === 'creditors'
      ? 'گزارش بستانکاران (بدهی به اشخاص و تامین‌کنندگان)'
      : 'گزارش کامل بدهکاران و بستانکاران (از بیشترین بدهکار تا بیشترین بستانکار)';

  const handleExportExcel = () => {
    const columns: ExportColumn[] = [
      { header: 'ردیف', key: 'rowNo', align: 'center', width: 8 },
      { header: 'کد شخص', key: 'code', align: 'center', width: 12 },
      { header: 'نام شخص / فروشگاه', key: 'name', width: 28 },
      { header: 'تلفن / موبایل', key: 'phone', align: 'center', width: 16 },
      { header: `جمع بدهکار (${settings.currency})`, key: 'totalDebit', align: 'left', format: 'number', width: 18 },
      { header: `جمع بستانکار (${settings.currency})`, key: 'totalCredit', align: 'left', format: 'number', width: 18 },
      { header: `مانده بدهکار (${settings.currency})`, key: 'debtorBalance', align: 'left', format: 'number', width: 18 },
      { header: `مانده بستانکار (${settings.currency})`, key: 'creditorBalance', align: 'left', format: 'number', width: 18 },
      { header: 'وضعیت حساب', key: 'status', align: 'center', width: 14 },
    ];

    exportStructuredExcel(`بدهکاران_بستانکاران_${mode}_${todayShamsi.replace(/\//g, '-')}`, [
      {
        sheetName:
          mode === 'debtors'
            ? 'لیست بدهکاران'
            : mode === 'creditors'
            ? 'لیست بستانکاران'
            : 'بدهکاران و بستانکاران',
        companyName: settings.companyName,
        reportTitle: modeTitle,
        subtitle: `تاریخ گزارش: ${todayShamsi}`,
        metaPairs: [
          { label: 'تعداد اشخاص', value: visibleRows.length },
          { label: 'جمع بدهکاران', value: formatCurrency(visibleDebtorsSum, settings.currency) },
          { label: 'جمع بستانکاران', value: formatCurrency(visibleCreditorsSum, settings.currency) },
        ],
        columns,
        rows: visibleRows.map((r, i) => ({
          rowNo: i + 1,
          code: r.contact.code || '-',
          name: r.contact.companyName
            ? `${r.contact.name} (${r.contact.companyName})`
            : r.contact.name,
          phone: r.contact.mobile || r.contact.phone || '-',
          totalDebit: r.totalDebit,
          totalCredit: r.totalCredit,
          debtorBalance: r.signedBalance > 0 ? r.signedBalance : 0,
          creditorBalance: r.signedBalance < 0 ? Math.abs(r.signedBalance) : 0,
          status: r.statusLabel,
        })),
        totalsRow: {
          name: 'جمع کل',
          debtorBalance: visibleDebtorsSum,
          creditorBalance: visibleCreditorsSum,
        },
      },
    ]);
  };

  const handleExportPdf = () => {
    exportStructuredPdf({
      companyName: settings.companyName,
      reportTitle: modeTitle,
      subtitle: `تاریخ گزارش: ${todayShamsi}`,
      landscape: true,
      metaPairs: [
        { label: 'تعداد اشخاص', value: toPersianDigits(visibleRows.length) },
        { label: 'جمع بدهکاران', value: formatCurrency(visibleDebtorsSum, settings.currency) },
        { label: 'جمع بستانکاران', value: formatCurrency(visibleCreditorsSum, settings.currency) },
      ],
      columns: [
        { header: 'ردیف', key: 'rowNo', align: 'center' },
        { header: 'نام شخص / فروشگاه', key: 'name' },
        { header: 'تماس', key: 'phone', align: 'center' },
        { header: `جمع بدهکار`, key: 'totalDebit', align: 'left', format: 'number' },
        { header: `جمع بستانکار`, key: 'totalCredit', align: 'left', format: 'number' },
        { header: `مانده (${settings.currency})`, key: 'absBalance', align: 'left', format: 'number' },
        { header: 'وضعیت', key: 'status', align: 'center' },
      ],
      rows: visibleRows.map((r, i) => ({
        rowNo: toPersianDigits(i + 1),
        name: r.contact.name,
        phone: r.contact.mobile || r.contact.phone || '-',
        totalDebit: r.totalDebit,
        totalCredit: r.totalCredit,
        absBalance: r.absBalance,
        status: r.statusLabel,
      })),
      totalsRow: {
        name: `جمع بدهکاران: ${formatCurrency(visibleDebtorsSum, settings.currency)} | جمع بستانکاران: ${formatCurrency(visibleCreditorsSum, settings.currency)}`,
      },
    });
  };

  const handleSendToBots = async () => {
    const botCfg = settings.botBackup;
    const hasTgTargets = Boolean(
      botCfg?.telegramEnabled &&
        (botCfg.telegramAdminChatIds?.trim() || botCfg.telegramReportManagerChatIds?.trim())
    );
    const hasBaleTargets = Boolean(
      botCfg?.baleEnabled &&
        (botCfg.baleAdminChatIds?.trim() || botCfg.baleReportManagerChatIds?.trim())
    );
    const isConfigured = Boolean(botCfg && (hasTgTargets || hasBaleTargets));

    if (!isConfigured) {
      setBotFeedback({
        type: 'error',
        text: 'ربات تلگرام یا بله و شناسه مدیران مجاز هنوز در بخش تنظیمات پیکربندی نشده است.',
      });
      return;
    }

    setIsSendingBot(true);
    setBotFeedback(null);
    try {
      const results = await dispatchDebtorsCreditorsToBots(botCfg, {
        mode,
        rows: visibleRows.map((r) => ({
          name: r.contact.name,
          companyName: r.contact.companyName,
          phone: r.contact.mobile || r.contact.phone,
          balance: r.signedBalance,
          totalDebit: r.totalDebit,
          totalCredit: r.totalCredit,
        })),
        totalDebtors: visibleDebtorsSum,
        totalCreditors: visibleCreditorsSum,
        companyName: settings.companyName,
        currency: settings.currency,
        dateStr: todayShamsi,
      });

      const okCount = results.filter((r) => r.success).length;
      if (okCount > 0) {
        setBotFeedback({
          type: 'success',
          text: `فایل PDF «${modeTitle}» با موفقیت به ${toPersianDigits(okCount)} مدیر مجاز در ربات ارسال شد.`,
        });
      } else {
        setBotFeedback({
          type: 'error',
          text: 'ارسال PDF به ربات ناموفق بود. توکن ربات و شناسه چت مدیران را در تنظیمات بررسی کنید.',
        });
      }
    } finally {
      setIsSendingBot(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Cohesive 3-Column Financial Summary Strip */}
      <section className="bg-white border border-[#E5E5DF] rounded-xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#ECECE6] overflow-hidden">
        <button
          type="button"
          onClick={() => setMode('debtors')}
          className="p-3.5 text-right hover:bg-[#FBFBF9] transition"
        >
          <div className="text-xs text-[#5C5C57]">جمع کل بدهکاران (مطالبات ما)</div>
          <div className="text-base sm:text-lg font-bold text-[#0F5C52] tabular-nums mt-0.5">
            {formatCurrency(totals.totalDebtors, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] tabular-nums mt-0.5">
            {toPersianDigits(totals.debtorsCount)} شخص بدهکار
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMode('creditors')}
          className="p-3.5 text-right hover:bg-[#FBFBF9] transition"
        >
          <div className="text-xs text-[#5C5C57]">جمع کل بستانکاران (بدهی ما)</div>
          <div className="text-base sm:text-lg font-bold text-[#B91C1C] tabular-nums mt-0.5">
            {formatCurrency(totals.totalCreditors, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] tabular-nums mt-0.5">
            {toPersianDigits(totals.creditorsCount)} شخص بستانکار
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMode('combined')}
          className="p-3.5 text-right hover:bg-[#FBFBF9] transition"
        >
          <div className="text-xs text-[#5C5C57]">تراز خالص حساب اشخاص</div>
          <div
            className={`text-base sm:text-lg font-bold tabular-nums mt-0.5 ${
              totals.netBalance >= 0 ? 'text-[#0F5C52]' : 'text-[#B91C1C]'
            }`}
          >
            {formatCurrency(Math.abs(totals.netBalance), settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] mt-0.5">
            {totals.netBalance >= 0 ? 'خالص مطالبات به نفع ما' : 'خالص تعهدات به اشخاص'}
          </div>
        </button>
      </section>

      {botFeedback && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            botFeedback.type === 'success'
              ? 'bg-[#ECF5F3] border-[#0F5C52]/25 text-[#0F5C52]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          {botFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{botFeedback.text}</span>
        </div>
      )}

      {/* Main Report Card */}
      <section className="bg-white border border-[#E5E5DF] rounded-xl overflow-hidden">
        {/* Controls Toolbar */}
        <div className="p-3 border-b border-[#ECECE6] bg-[#FBFBF9] space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            {/* 3-Mode Segmented Control */}
            <div className="inline-flex items-center gap-1 bg-[#EFEFEA] p-0.5 rounded-lg overflow-x-auto scrollbar-none max-w-full">
              {[
                {
                  id: 'combined',
                  label: 'ترکیبی (بیشترین بدهکار تا بیشترین بستانکار)',
                },
                {
                  id: 'debtors',
                  label: `فقط بدهکاران (${toPersianDigits(totals.debtorsCount)})`,
                },
                {
                  id: 'creditors',
                  label: `فقط بستانکاران (${toPersianDigits(totals.creditorsCount)})`,
                },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id as ReportMode)}
                  className={`px-2.5 py-1.5 rounded-md text-xs whitespace-nowrap transition ${
                    mode === m.id
                      ? 'bg-white text-[#171717] font-semibold shadow-2xs'
                      : 'text-[#5C5C57] hover:text-[#171717]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Export & Bot Dispatch Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={visibleRows.length === 0}
                className="px-2.5 py-1.5 bg-white hover:bg-[#F2F2EE] border border-[#DCDBD4] rounded-lg text-xs font-medium text-[#2E2E2B] flex items-center gap-1.5 whitespace-nowrap transition disabled:opacity-40"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F5C52]" />
                <span>اکسل</span>
              </button>

              <button
                type="button"
                onClick={handleExportPdf}
                disabled={visibleRows.length === 0}
                className="px-2.5 py-1.5 bg-white hover:bg-[#F2F2EE] border border-[#DCDBD4] rounded-lg text-xs font-medium text-[#2E2E2B] flex items-center gap-1.5 whitespace-nowrap transition disabled:opacity-40"
              >
                <FileText className="w-3.5 h-3.5 text-[#B45309]" />
                <span>PDF</span>
              </button>

              <button
                type="button"
                disabled={isSendingBot || visibleRows.length === 0}
                onClick={() => void handleSendToBots()}
                className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B473F] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSendingBot ? 'در حال ارسال...' : 'ارسال به ربات'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجو نام شخص، فروشگاه یا تلفن..."
                className="ledger-input !pr-8 !py-1.5 !text-xs"
              />
            </div>

            {mode === 'combined' && (
              <label className="flex items-center gap-1.5 text-xs text-[#5C5C57] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showZeroBalances}
                  onChange={(e) => setShowZeroBalances(e.target.checked)}
                  className="rounded border-[#DCDBD4] text-[#0F5C52]"
                />
                <span>نمایش اشخاص تسویه‌شده (مانده صفر)</span>
              </label>
            )}
          </div>
        </div>

        {/* Fit-to-screen + Two-finger Pinch-Zoomable Report Table */}
        {visibleRows.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Users className="w-8 h-8 text-[#A1A19A] mx-auto" />
            <div className="text-sm font-semibold text-[#171717]">
              شخصی با این فیلتر یافت نشد
            </div>
          </div>
        ) : (
          <PinchZoomReportWrapper contentMinWidth={720}>
            <table className="w-full text-right text-xs border-collapse">
              <thead className="bg-[#F7F7F5] text-[#5C5C57] font-semibold border-b border-[#E5E5DF]">
                <tr>
                  <th className="py-2.5 px-3 text-center w-12">ردیف</th>
                  <th className="py-2.5 px-3">نام شخص / فروشگاه</th>
                  <th className="py-2.5 px-3">شماره تماس</th>
                  <th className="py-2.5 px-3 text-left">جمع بدهکار</th>
                  <th className="py-2.5 px-3 text-left">جمع بستانکار</th>
                  <th className="py-2.5 px-3 text-left">مانده نهایی ({settings.currency})</th>
                  <th className="py-2.5 px-3 text-center w-24">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEA]">
                {visibleRows.map((row, idx) => {
                  const isDebtor = row.signedBalance > 0;
                  const isCreditor = row.signedBalance < 0;
                  return (
                    <tr key={row.contact.id} className="hover:bg-[#FBFBF9] transition">
                      <td className="py-2.5 px-3 text-center font-mono tabular-nums text-[#8A8A82]">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-[#171717]">{row.contact.name}</div>
                        {row.contact.companyName && (
                          <div className="text-[11px] text-[#8A8A82]">{row.contact.companyName}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#5C5C57]" dir="ltr">
                        {row.contact.mobile || row.contact.phone || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-left font-mono tabular-nums text-[#5C5C57]">
                        {Math.round(row.totalDebit).toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3 text-left font-mono tabular-nums text-[#5C5C57]">
                        {Math.round(row.totalCredit).toLocaleString('en-US')}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-left font-bold font-mono tabular-nums ${
                          isDebtor
                            ? 'text-[#0F5C52]'
                            : isCreditor
                            ? 'text-[#B91C1C]'
                            : 'text-[#8A8A82]'
                        }`}
                      >
                        {Math.round(row.absBalance).toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            isDebtor
                              ? 'text-[#0F5C52]'
                              : isCreditor
                              ? 'text-[#B91C1C]'
                              : 'text-[#8A8A82]'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isDebtor
                                ? 'bg-[#0F5C52]'
                                : isCreditor
                                ? 'bg-[#B91C1C]'
                                : 'bg-[#A1A19A]'
                            }`}
                          />
                          <span>{row.statusLabel}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-[#F7F7F5] border-t border-[#DCDBD4] font-bold text-xs">
                <tr>
                  <td colSpan={3} className="py-2.5 px-3 text-[#171717]">
                    جمع کل ({toPersianDigits(visibleRows.length)} شخص)
                  </td>
                  <td className="py-2.5 px-3 text-left font-mono tabular-nums text-[#0F5C52]">
                    بدهکاران: {Math.round(visibleDebtorsSum).toLocaleString('en-US')}
                  </td>
                  <td className="py-2.5 px-3 text-left font-mono tabular-nums text-[#B91C1C]">
                    بستانکاران: {Math.round(visibleCreditorsSum).toLocaleString('en-US')}
                  </td>
                  <td className="py-2.5 px-3 text-left font-mono tabular-nums text-[#171717]">
                    {Math.round(Math.abs(visibleDebtorsSum - visibleCreditorsSum)).toLocaleString('en-US')}
                  </td>
                  <td className="py-2.5 px-3 text-center text-[#5C5C57]">
                    {visibleDebtorsSum >= visibleCreditorsSum ? 'مطالبه خالص' : 'بدهی خالص'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </PinchZoomReportWrapper>
        )}
      </section>
    </div>
  );
};
