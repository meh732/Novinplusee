import React, { useState } from 'react';
import { Contact } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import { calculateContactCardex } from '../../utils/financialCalculations';
import { formatCurrency, numberToWordsPersian } from '../../utils/dateUtils';
import {
  exportStructuredExcel,
  exportStructuredPdf,
  type ExportColumn,
} from '../../utils/reportExportUtils';
import { ReceiptPaymentModal } from '../finance/ReceiptPaymentModal';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import { Printer, X, User, Building2, ArrowDownLeft, ArrowUpRight, FileSpreadsheet } from 'lucide-react';

interface ContactCardexModalProps {
  contact: Contact;
  onClose: () => void;
}

export const ContactCardexModal: React.FC<ContactCardexModalProps> = ({ contact: propContact, onClose }) => {
  const { contacts, invoices, vouchers, expenses, financialTransactions, cheques, settings } = useAccounting();
  const [txModalType, setTxModalType] = useState<'receipt' | 'payment' | null>(null);

  const contact = contacts.find((c) => c.id === propContact.id) || propContact;

  const cardex = calculateContactCardex(
    contact,
    invoices,
    vouchers,
    expenses,
    financialTransactions,
    cheques
  );

  const buildExportPayload = () => {
    const columns: ExportColumn[] = [
      { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
      { header: 'تاریخ', key: 'date', align: 'center', width: 13 },
      { header: 'نوع عملیات', key: 'documentType', align: 'center', width: 15 },
      { header: 'شماره مدرک', key: 'documentNumber', align: 'center', width: 13 },
      { header: 'بانک / صندوق / مرجع', key: 'accountOrBank', align: 'right', width: 20 },
      { header: 'شرح رویداد مالی', key: 'description', align: 'right', width: 34 },
      { header: `بدهکار (${settings.currency})`, key: 'debit', align: 'left', format: 'number', width: 16 },
      { header: `بستانکار (${settings.currency})`, key: 'credit', align: 'left', format: 'number', width: 16 },
      { header: `مانده (${settings.currency})`, key: 'balance', align: 'left', format: 'number', width: 18 },
      { header: 'تشخیص', key: 'balanceType', align: 'center', width: 10 },
    ];
    const rows = cardex.rows.map((r, i) => ({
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
      description: 'جمع کل گردش‌ها و مانده نهایی',
      debit: cardex.totalDebit,
      credit: cardex.totalCredit,
      balance: cardex.finalBalance,
      balanceType: cardex.finalBalanceType,
    };
    return { columns, rows, totalsRow };
  };

  const handleExportExcel = () => {
    const { columns, rows, totalsRow } = buildExportPayload();
    exportStructuredExcel(`صورتحساب-${contact.name}.xlsx`, [
      {
        sheetName: `صورتحساب ${contact.name}`,
        companyName: settings.companyName,
        reportTitle: `صورتحساب و کاردکس طرف‌حساب — ${contact.name}`,
        subtitle: `کد شخص: ${contact.code} | تلفن: ${contact.mobile || contact.phone || '-'}`,
        metaPairs: [
          { label: 'طرف‌حساب', value: contact.name },
          { label: 'کد شخص', value: contact.code },
          { label: 'مانده اول دوره', value: formatCurrency(cardex.initialBalance, settings.currency) },
          { label: 'مانده نهایی', value: `${formatCurrency(cardex.finalBalance, settings.currency)} (${cardex.finalBalanceType})` },
        ],
        columns,
        rows,
        totalsRow,
        footerNote: `مانده به حروف: ${numberToWordsPersian(cardex.finalBalance)} ${settings.currency} (${cardex.finalBalanceType})`,
      },
    ]);
  };

  const handleExportPdf = () => {
    const { columns, rows, totalsRow } = buildExportPayload();
    exportStructuredPdf({
      companyName: settings.companyName,
      reportTitle: `صورتحساب و کاردکس طرف‌حساب — ${contact.name}`,
      subtitle: `کد شخص: ${contact.code} | تلفن: ${contact.mobile || contact.phone || '-'}`,
      landscape: true,
      metaPairs: [
        { label: 'طرف‌حساب', value: contact.name },
        { label: 'تلفن', value: contact.mobile || contact.phone || '-' },
        { label: 'کد ملی/اقتصادی', value: contact.nationalCode || contact.economicCode || '-' },
        { label: 'سقف اعتبار', value: formatCurrency(contact.creditLimit, settings.currency) },
      ],
      summaryCards: [
        { label: 'مانده اول دوره', value: formatCurrency(cardex.initialBalance, settings.currency) },
        { label: 'مجموع بدهکار', value: formatCurrency(cardex.totalDebit, settings.currency), tone: 'negative' },
        { label: 'مجموع بستانکار', value: formatCurrency(cardex.totalCredit, settings.currency), tone: 'positive' },
        { label: `مانده نهایی (${cardex.finalBalanceType})`, value: formatCurrency(cardex.finalBalance, settings.currency), tone: 'accent' },
      ],
      columns,
      rows,
      totalsRow,
      footerNote: `مانده نهایی به حروف: ${numberToWordsPersian(cardex.finalBalance)} ${settings.currency} (${cardex.finalBalanceType})`,
      signatures: [`امور مالی ${settings.companyName} (مهر و امضا)`, `تاییدیه طرف‌حساب ${contact.name} (امضا و تاریخ)`],
    });
  };

  return (
    <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-6xl max-h-[100dvh] sm:max-h-[94dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
        {/* Top Controls */}
        <div className="no-print px-3 py-2 sm:px-4 sm:py-3 border-b border-[#E5E5DF] flex flex-wrap items-center justify-between gap-2 bg-[#FBFBF9] rounded-t-2xl shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center">
              <User className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-[#171717] text-sm">
                کاردکس ریز حساب و صورتحساب: {contact.name} ({contact.code})
              </h3>
              <span className="text-[11px] text-[#5C5C57]">
                تمامی فاکتورها، واریزی‌ها، برداشت‌ها، بانک‌ها، چک‌ها و مانده خط به خط
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTxModalType('receipt')}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-[#ECF5F3] text-[#15803D] border border-[#D4D4CC] rounded-xl text-xs font-semibold transition"
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>ثبت دریافت</span>
            </button>
            <button
              type="button"
              onClick={() => setTxModalType('payment')}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-[#FEF2F2] text-[#B91C1C] border border-[#D4D4CC] rounded-xl text-xs font-semibold transition"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>ثبت پرداخت</span>
            </button>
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
              id="btn-print-cardex"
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
          <PinchZoomReportWrapper contentMinWidth={900} className="rounded-lg border border-[#E5E5DF] bg-white">
            {/* Official Company Header */}
            <div className="border-2 border-[#171717] p-4 rounded-lg space-y-3 bg-white">
            <div className="flex items-start justify-between border-b-2 border-[#171717] pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-[#0F5C52] text-white rounded-lg flex items-center justify-center font-bold">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">{settings.companyName}</h2>
                  <p className="text-[11px] text-slate-600">گزارش رسمی گردش حساب و کاردکس اشخاص</p>
                </div>
              </div>

              <div className="text-center">
                <h1 className="text-base font-black text-slate-900 border-b border-slate-400 pb-0.5">
                  صورت‌حساب و کاردکس طرف‌حساب
                </h1>
                <span className="text-[10px] text-slate-500">حسابداری مالی و بازرگانی</span>
              </div>

              <div className="text-left text-xs space-y-1 font-mono">
                <div>کد شخص: <span className="font-bold">{contact.code}</span></div>
                <div>تاریخ گزارش: <span className="font-bold">{new Date().toLocaleDateString('fa-IR')}</span></div>
              </div>
            </div>

            {/* Contact Information Bar */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 bg-slate-50 p-2.5 rounded border border-slate-300 text-xs">
              <div>نام طرف حساب: <strong>{contact.name}</strong></div>
              <div>تلفن: <span className="font-mono">{contact.phone || contact.mobile || '-'}</span></div>
              <div>کد اقتصادی/ملی: <span className="font-mono">{contact.nationalCode || contact.economicCode || '-'}</span></div>
              <div>سقف اعتبار: <span className="font-mono">{formatCurrency(contact.creditLimit, settings.currency)}</span></div>
              <div>
                مانده اول دوره:{' '}
                <strong className="font-mono text-indigo-700">
                  {cardex.initialBalance > 0
                    ? `${formatCurrency(cardex.initialBalance, settings.currency)} (${cardex.initialBalanceType === 'credit' ? 'بستانکار' : 'بدهکار'})`
                    : '۰'}
                </strong>
              </div>
              {contact.address && <div className="col-span-2 md:col-span-5">نشانی: {contact.address}</div>}
            </div>

            {/* Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-xs">
                <div className="text-amber-900 font-semibold">مانده اول دوره (افتتاحیه)</div>
                <div className="text-sm font-bold font-mono text-amber-900 mt-1">
                  {cardex.initialBalance > 0
                    ? `${formatCurrency(cardex.initialBalance, settings.currency)} (${cardex.initialBalanceType === 'credit' ? 'بستانکار' : 'بدهکار'})`
                    : formatCurrency(0, settings.currency)}
                </div>
              </div>
              <div className="p-2.5 bg-indigo-50 border border-indigo-200 rounded text-xs">
                <div className="text-indigo-800 font-semibold">مجموع گردش بدهکار</div>
                <div className="text-sm font-bold font-mono text-indigo-900 mt-1">
                  {formatCurrency(cardex.totalDebit, settings.currency)}
                </div>
              </div>
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-xs">
                <div className="text-emerald-800 font-semibold">مجموع گردش بستانکار</div>
                <div className="text-sm font-bold font-mono text-emerald-900 mt-1">
                  {formatCurrency(cardex.totalCredit, settings.currency)}
                </div>
              </div>
              <div className="p-2.5 bg-slate-100 border border-slate-300 rounded text-xs">
                <div className="text-slate-800 font-semibold">مانده نهایی حساب</div>
                <div className="text-sm font-bold font-mono mt-1 flex items-center gap-1">
                  <span className={cardex.finalBalanceType === 'بدهکار' ? 'text-rose-700' : 'text-emerald-700'}>
                    {formatCurrency(cardex.finalBalance, settings.currency)}
                  </span>
                  <span className="text-[11px] font-bold text-slate-700">({cardex.finalBalanceType})</span>
                </div>
              </div>
            </div>

            {/* Cardex Transactions Table */}
            <div>
              <table className="w-full text-right text-xs border border-slate-300">
                <thead className="bg-[#EFEFEA] text-[#171717] font-bold border-b border-[#D4D4CC]">
                  <tr>
                    <th className="py-2 px-2 w-8 text-center border-l border-[#D4D4CC]">#</th>
                    <th className="py-2 px-2 w-24 border-l border-[#D4D4CC] font-mono">تاریخ</th>
                    <th className="py-2 px-2 w-24 border-l border-[#D4D4CC]">نوع عملیات</th>
                    <th className="py-2 px-2 w-20 border-l border-[#D4D4CC] font-mono">مدرک</th>
                    <th className="py-2 px-2.5 border-l border-[#D4D4CC]">بانک / صندوق / مرجع</th>
                    <th className="py-2 px-2.5 border-l border-[#D4D4CC]">شرح تراکنش و رویداد مالی</th>
                    <th className="py-2 px-2.5 w-28 text-left border-l border-[#D4D4CC]">بدهکار ({settings.currency})</th>
                    <th className="py-2 px-2.5 w-28 text-left border-l border-[#D4D4CC]">بستانکار ({settings.currency})</th>
                    <th className="py-2 px-2.5 w-36 text-left">مانده خط به خط</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {cardex.rows.map((row, idx) => (
                    <tr
                      key={row.id || idx}
                      className={
                        row.id === 'init-bal'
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
                      <td className="py-2 px-2 border-l border-[#EFEFEA] text-[11px] font-semibold text-[#3F3F3B] whitespace-nowrap">
                        {row.documentType}
                      </td>
                      <td className="py-2 px-2 border-l border-[#EFEFEA] font-mono font-semibold text-[#171717]">
                        {row.documentNumber}
                      </td>
                      <td className="py-2 px-2.5 border-l border-[#EFEFEA] text-[11px] text-[#0F5C52]">
                        {row.accountOrBank || '-'}
                        {row.referenceCode ? (
                          <span className="font-mono text-[#8A8A82] mr-1">({row.referenceCode})</span>
                        ) : null}
                      </td>
                      <td className="py-2 px-2.5 border-l border-[#EFEFEA] font-medium text-[#171717]">
                        {row.description}
                      </td>
                      <td className="py-2 px-2.5 border-l border-[#EFEFEA] font-mono tabular-nums font-semibold text-left text-[#B91C1C]">
                        {row.debit > 0 ? row.debit.toLocaleString() : '۰'}
                      </td>
                      <td className="py-2 px-2.5 border-l border-[#EFEFEA] font-mono tabular-nums font-semibold text-left text-[#15803D]">
                        {row.credit > 0 ? row.credit.toLocaleString() : '۰'}
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums font-bold text-left text-[#171717] whitespace-nowrap bg-[#FBFBF9]">
                        <span className={row.balanceType === 'بدهکار' ? 'text-[#B91C1C]' : 'text-[#15803D]'}>
                          {row.balance.toLocaleString()}
                        </span>{' '}
                        <span className="text-[10px] text-[#5C5C57] font-sans">({row.balanceType})</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[#F2F2EE] font-bold border-t-2 border-[#D4D4CC]">
                  <tr>
                    <td colSpan={6} className="py-2.5 px-3 border-l border-[#D4D4CC] text-right">
                      جمع کل گردش‌ها (شامل مانده اول دوره):
                    </td>
                    <td className="py-2.5 px-2.5 border-l border-[#D4D4CC] text-left font-mono tabular-nums text-[#B91C1C]">
                      {cardex.totalDebit.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 border-l border-[#D4D4CC] text-left font-mono tabular-nums text-[#15803D]">
                      {cardex.totalCredit.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-left font-mono tabular-nums text-[#0F5C52] font-black">
                      {cardex.finalBalance.toLocaleString()} ({cardex.finalBalanceType})
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* In words summary */}
            <div className="p-2 bg-slate-50 rounded border border-slate-300 text-xs">
              <span className="font-bold">مانده به حروف: </span>
              <span>
                {numberToWordsPersian(cardex.finalBalance)} {settings.currency} ({cardex.finalBalanceType})
              </span>
            </div>

            {/* Signatures */}
            <div className="grid grid-cols-2 gap-8 pt-6 text-center text-xs font-semibold text-slate-700">
              <div>امور مالی {settings.companyName} (مهر و امضا)</div>
              <div>تاییدیه طرف حساب {contact.name} (امضا و تاریخ)</div>
            </div>
          </div>
          </PinchZoomReportWrapper>
        </div>

        {txModalType && (
          <ReceiptPaymentModal
            type={txModalType}
            defaultContactId={contact.id}
            onClose={() => setTxModalType(null)}
          />
        )}
      </div>
    </div>
  );
};
