import React from 'react';
import { BankAccount } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import { calculateBankCardex } from '../../utils/financialCalculations';
import { formatCurrency, numberToWordsPersian } from '../../utils/dateUtils';
import {
  exportStructuredExcel,
  exportStructuredPdf,
  type ExportColumn,
} from '../../utils/reportExportUtils';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import { Printer, X, Landmark, Building2, FileSpreadsheet } from 'lucide-react';

interface BankCardexModalProps {
  account: BankAccount;
  onClose: () => void;
}

export const BankCardexModal: React.FC<BankCardexModalProps> = ({ account: propAccount, onClose }) => {
  const { bankAccounts, invoices, expenses, vouchers, financialTransactions, cheques, settings } = useAccounting();

  const account = bankAccounts.find((b) => b.id === propAccount.id) || propAccount;

  const cardex = calculateBankCardex(
    account,
    invoices,
    expenses,
    vouchers,
    financialTransactions,
    cheques
  );

  const accountTypeLabel =
    account.type === 'bank'
      ? 'حساب بانکی'
      : account.type === 'cash'
      ? 'صندوق نقدی'
      : 'دستگاه کارتخوان (POS)';

  const buildExportPayload = () => {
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
    const rows = cardex.rows.map((r, i) => ({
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
      description: 'جمع کل گردش (شامل موجودی اول دوره)',
      inflow: cardex.totalInflow,
      outflow: cardex.totalOutflow,
      balance: cardex.currentBalance,
    };
    return { columns, rows, totalsRow };
  };

  const handleExportExcel = () => {
    const { columns, rows, totalsRow } = buildExportPayload();
    exportStructuredExcel(`گردش-بانک-${account.code}.xlsx`, [
      {
        sheetName: `گردش ${account.title}`,
        companyName: settings.companyName,
        reportTitle: `صورتحساب گردش و مانده خط به خط — ${account.title}`,
        subtitle: `نوع: ${accountTypeLabel} | کد حساب: ${account.code}`,
        metaPairs: [
          { label: 'عنوان حساب', value: account.title },
          { label: 'شماره حساب/کارت', value: account.accountNumber || account.cardNumber || '-' },
          { label: 'موجودی اول دوره', value: formatCurrency(cardex.initialBalance, settings.currency) },
          { label: 'موجودی قطعی نهایی', value: formatCurrency(cardex.currentBalance, settings.currency) },
        ],
        columns,
        rows,
        totalsRow,
        footerNote: `موجودی نهایی به حروف: ${numberToWordsPersian(cardex.currentBalance)} ${settings.currency}`,
      },
    ]);
  };

  const handleExportPdf = () => {
    const { columns, rows, totalsRow } = buildExportPayload();
    exportStructuredPdf({
      companyName: settings.companyName,
      reportTitle: `کاردکس و صورتحساب گردش ${accountTypeLabel} — ${account.title}`,
      subtitle: `کد حساب: ${account.code} | شماره حساب/کارت: ${account.accountNumber || account.cardNumber || '-'}`,
      landscape: true,
      metaPairs: [
        { label: 'عنوان حساب', value: account.title },
        { label: 'نوع حساب', value: accountTypeLabel },
        { label: 'شماره شبا', value: account.shebaNumber || '-' },
        { label: 'موجودی اول دوره', value: formatCurrency(cardex.initialBalance, settings.currency) },
      ],
      summaryCards: [
        { label: 'موجودی اول دوره', value: formatCurrency(cardex.initialBalance, settings.currency) },
        { label: 'واریزی‌های طی دوره', value: formatCurrency(cardex.periodInflow, settings.currency), tone: 'positive' },
        { label: 'برداشت‌های طی دوره', value: formatCurrency(cardex.totalOutflow, settings.currency), tone: 'negative' },
        { label: 'موجودی لحظه‌ای نهایی', value: formatCurrency(cardex.currentBalance, settings.currency), tone: 'accent' },
      ],
      columns,
      rows,
      totalsRow,
      footerNote: `موجودی نهایی به حروف: ${numberToWordsPersian(cardex.currentBalance)} ${settings.currency} تمام`,
      signatures: ['خزانه‌دار / حسابدار', 'مدیریت مالی (مهر و امضا)'],
    });
  };

  return (
    <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-6xl max-h-[100dvh] sm:max-h-[94dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
        {/* Top Controls */}
        <div className="no-print px-3 py-2 sm:px-4 sm:py-3 border-b border-[#E5E5DF] flex flex-wrap items-center justify-between gap-2 bg-[#FBFBF9] rounded-t-2xl shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center">
              <Landmark className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-[#171717] text-sm">
                کاردکس ریز تراکنش‌ها و گردش: {account.title}
              </h3>
              <span className="text-[11px] text-[#5C5C57]">
                موجودی اول دوره، واریزی‌ها، برداشت‌ها، هزینه‌ها، چک‌ها و مانده لحظه‌ای خط به خط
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
              id="btn-print-bank-cardex"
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

        {/* Printable Area — Fit-to-Screen + 2-Finger Pinch-to-Zoom on Mobile */}
        <div className="p-2 sm:p-4 overflow-y-auto overflow-x-hidden print-page font-sans text-[#171717] space-y-3">
          <PinchZoomReportWrapper contentMinWidth={880} className="rounded-lg border border-[#E5E5DF] bg-white">
          <div className="border-2 border-[#171717] p-3.5 rounded-lg space-y-3 bg-white">
            {/* Header */}
            <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-[#0F5C52] text-white rounded-lg flex items-center justify-center font-bold">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">{settings.companyName}</h2>
                  <p className="text-[11px] text-slate-600">گزارش کاردکس نقد و بانک و جریان وجوه</p>
                </div>
              </div>

              <div className="text-center">
                <h1 className="text-base font-black text-slate-900 border-b border-slate-400 pb-0.5">
                  کاردکس و گردش حساب {accountTypeLabel}
                </h1>
                <span className="text-[10px] text-slate-500">کنترل نقدینگی و مغایرت‌گیری بانکی</span>
              </div>

              <div className="text-left text-xs space-y-1 font-mono">
                <div>تاریخ: <span className="font-bold">{new Date().toLocaleDateString('fa-IR')}</span></div>
                <div>کد حساب: <span className="font-bold">{account.code}</span></div>
              </div>
            </div>

            {/* Account Info Box */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 bg-slate-50 p-2.5 rounded border border-slate-300 text-xs">
              <div>عنوان حساب: <strong>{account.title}</strong></div>
              <div>نوع حساب: <span>{accountTypeLabel}</span></div>
              <div>شماره حساب/کارت: <span className="font-mono">{account.accountNumber || account.cardNumber || '-'}</span></div>
              <div>شماره شبا: <span className="font-mono">{account.shebaNumber || '-'}</span></div>
              <div>
                موجودی اول دوره:{' '}
                <strong className="font-mono text-indigo-700">
                  {formatCurrency(cardex.initialBalance, settings.currency)}
                </strong>
              </div>
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-2.5 bg-indigo-50 border border-indigo-200 rounded text-xs">
                <div className="text-indigo-800 font-semibold">موجودی اول دوره (افتتاحیه)</div>
                <div className="text-sm font-bold font-mono text-indigo-900 mt-1">
                  {formatCurrency(cardex.initialBalance, settings.currency)}
                </div>
              </div>
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-xs">
                <div className="text-emerald-800 font-semibold">واریزی‌های طی دوره</div>
                <div className="text-sm font-bold font-mono text-emerald-900 mt-1">
                  {formatCurrency(cardex.periodInflow, settings.currency)}
                </div>
              </div>
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs">
                <div className="text-rose-800 font-semibold">برداشت‌های طی دوره</div>
                <div className="text-sm font-bold font-mono text-rose-900 mt-1">
                  {formatCurrency(cardex.totalOutflow, settings.currency)}
                </div>
              </div>
              <div className="p-2.5 bg-slate-100 border border-slate-300 rounded text-xs">
                <div className="text-slate-800 font-semibold">موجودی لحظه‌ای نهایی</div>
                <div className="text-sm font-bold font-mono text-indigo-900 mt-1">
                  {formatCurrency(cardex.currentBalance, settings.currency)}
                </div>
              </div>
            </div>

            {/* Transactions Table */}
            <div>
              <table className="w-full text-right text-xs border border-slate-300">
                <thead className="bg-[#EFEFEA] text-[#171717] font-bold border-b border-[#D4D4CC]">
                  <tr>
                    <th className="py-2 px-2 w-8 text-center border-l border-[#D4D4CC]">#</th>
                    <th className="py-2 px-2 w-24 border-l border-[#D4D4CC] font-mono">تاریخ</th>
                    <th className="py-2 px-2 w-24 border-l border-[#D4D4CC] font-mono">شماره مدرک</th>
                    <th className="py-2 px-2.5 border-l border-[#D4D4CC]">طرف‌حساب</th>
                    <th className="py-2 px-2.5 border-l border-[#D4D4CC]">شرح رویداد مالی</th>
                    <th className="py-2 px-2.5 w-28 text-left border-l border-[#D4D4CC]">واریز ({settings.currency})</th>
                    <th className="py-2 px-2.5 w-28 text-left border-l border-[#D4D4CC]">برداشت ({settings.currency})</th>
                    <th className="py-2 px-2.5 w-32 text-left">مانده لحظه‌ای</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {cardex.rows.map((row, idx) => (
                    <tr
                      key={row.id || idx}
                      className={
                        row.id === 'init-bank'
                          ? 'bg-[#ECF5F3]/60 font-semibold'
                          : 'hover:bg-[#FBFBF9]'
                      }
                    >
                      <td className="py-2 px-2 text-center border-l border-[#EFEFEA] font-mono text-[#8A8A82]">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-2 border-l border-[#EFEFEA] font-mono text-[#5C5C57] whitespace-nowrap">
                        {row.date}
                      </td>
                      <td className="py-2 px-2 border-l border-[#EFEFEA] font-mono font-semibold text-[#171717]">
                        {row.documentNumber}
                      </td>
                      <td className="py-2 px-2.5 border-l border-[#EFEFEA] text-[11px] text-[#0F5C52]">
                        {row.contactName || '-'}
                      </td>
                      <td className="py-2 px-2.5 border-l border-[#EFEFEA] font-medium text-[#171717]">
                        {row.description}
                      </td>
                      <td className="py-2 px-2.5 border-l border-[#EFEFEA] font-mono tabular-nums font-semibold text-left text-[#15803D]">
                        {row.inflow > 0 ? row.inflow.toLocaleString() : '۰'}
                      </td>
                      <td className="py-2 px-2.5 border-l border-[#EFEFEA] font-mono tabular-nums font-semibold text-left text-[#B91C1C]">
                        {row.outflow > 0 ? row.outflow.toLocaleString() : '۰'}
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums font-bold text-left text-[#171717] bg-[#FBFBF9]">
                        {row.balance.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[#F2F2EE] font-bold border-t-2 border-[#D4D4CC]">
                  <tr>
                    <td colSpan={5} className="py-2.5 px-3 border-l border-[#D4D4CC] text-right">
                      جمع کل گردش‌ها (شامل موجودی اول دوره):
                    </td>
                    <td className="py-2.5 px-2.5 border-l border-[#D4D4CC] text-left font-mono tabular-nums text-[#15803D]">
                      {cardex.totalInflow.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 border-l border-[#D4D4CC] text-left font-mono tabular-nums text-[#B91C1C]">
                      {cardex.totalOutflow.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#0F5C52] font-black">
                      {cardex.currentBalance.toLocaleString()}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* In words summary */}
            <div className="p-2 bg-slate-50 rounded border border-slate-300 text-xs">
              <span className="font-bold">موجودی نهایی به حروف: </span>
              <span>
                {numberToWordsPersian(cardex.currentBalance)} {settings.currency} تمام
              </span>
            </div>
          </div>
          </PinchZoomReportWrapper>
        </div>
      </div>
    </div>
  );
};
