import React, { useMemo, useState } from 'react';
import {
  X,
  Calculator,
  Calendar,
  FileSpreadsheet,
  FileText,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { useAccounting } from '../../context/AccountingContext';
import { ChequeRecord } from '../../types/accounting';
import {
  formatCurrency,
  getCurrentShamsiDate,
  numberToWordsPersian,
  toPersianDigits,
} from '../../utils/dateUtils';
import {
  calculateChequesRas,
  compareShamsiDates,
  formatSayadId,
  getChequeStatusLabel,
} from '../../utils/chequeUtils';
import { exportStructuredExcel, exportStructuredPdf } from '../../utils/reportExportUtils';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';

interface ChequeRasReportModalProps {
  selectedCheques: ChequeRecord[];
  initialBaseDate?: string;
  onClose: () => void;
}

export const ChequeRasReportModal: React.FC<ChequeRasReportModalProps> = ({
  selectedCheques,
  initialBaseDate,
  onClose,
}) => {
  const { settings } = useAccounting();
  const todayShamsi = getCurrentShamsiDate();
  const [baseDate, setBaseDate] = useState<string>(initialBaseDate || todayShamsi);

  const sortedCheques = useMemo(
    () => [...selectedCheques].sort((a, b) => compareShamsiDates(a.dueDate, b.dueDate)),
    [selectedCheques]
  );

  const ras = useMemo(
    () => calculateChequesRas(sortedCheques, baseDate),
    [sortedCheques, baseDate]
  );

  const firstMonthDay = useMemo(() => {
    const parts = todayShamsi.split('/');
    if (parts.length === 3) return `${parts[0]}/${parts[1]}/01`;
    return todayShamsi;
  }, [todayShamsi]);

  const handleExportExcel = () => {
    exportStructuredExcel(`گزارش_رأس_چک_${baseDate.replace(/\//g, '-')}`, [
      {
        sheetName: 'گزارش رأس و جمع چک‌ها',
        companyName: settings.companyName,
        reportTitle: 'گزارش رسمی چک‌های انتخاب‌شده و محاسبه رأس چک',
        subtitle: `تاریخ مبدا محاسبه: ${baseDate} | تاریخ تنظیم گزارش: ${todayShamsi}`,
        metaPairs: [
          { label: 'تعداد فقره چک', value: `${ras.count} فقره` },
          { label: 'جمع کل مبالغ', value: formatCurrency(ras.totalAmount, settings.currency) },
          { label: 'تاریخ مبدا', value: baseDate },
          {
            label: 'مدت رأس از مبدا',
            value: `${ras.weightedAverageDays.toFixed(1)} روز (${ras.durationSummary})`,
          },
          { label: 'تاریخ دقیق رأس چک', value: ras.rasDateShamsi },
        ],
        columns: [
          { header: 'ردیف', key: 'rowNo', align: 'center', width: 8 },
          { header: 'شماره چک', key: 'chequeNumber', align: 'center', width: 16 },
          { header: 'تاریخ سررسید', key: 'dueDate', align: 'center', width: 14 },
          { header: 'فاصله تا مبدا (روز)', key: 'daysFromBase', align: 'center', width: 16 },
          { header: `مبلغ (${settings.currency})`, key: 'amount', align: 'left', format: 'number', width: 20 },
          { header: 'طرف‌حساب', key: 'contactName', width: 22 },
          { header: 'بانک', key: 'bankName', width: 16 },
          { header: 'شناسه صیاد', key: 'sayad', align: 'center', width: 20 },
          { header: 'نوع', key: 'typeLabel', align: 'center', width: 14 },
          { header: 'وضعیت', key: 'statusLabel', width: 20 },
        ],
        rows: ras.rows.map((item, idx) => ({
          rowNo: idx + 1,
          chequeNumber: item.cheque.chequeNumber,
          dueDate: item.cheque.dueDate,
          daysFromBase: item.daysFromBase,
          amount: item.cheque.amount,
          contactName: item.cheque.contactName,
          bankName: item.cheque.bankName,
          sayad: formatSayadId(item.cheque.sayadId || item.cheque.sayadNumber) || '-',
          typeLabel: item.cheque.type === 'receive' ? 'دریافتی' : 'صادره',
          statusLabel: getChequeStatusLabel(item.cheque.status, item.cheque.type),
        })),
        totalsRow: {
          chequeNumber: `جمع: ${ras.count} فقره`,
          dueDate: `رأس: ${ras.rasDateShamsi}`,
          daysFromBase: `${ras.roundedDays} روز`,
          amount: ras.totalAmount,
        },
      },
    ]);
  };

  const handleExportPdf = () => {
    exportStructuredPdf({
      companyName: settings.companyName,
      reportTitle: 'گزارش چک‌های انتخاب‌شده و محاسبه دقیق رأس چک',
      subtitle: `تاریخ مبدا: ${baseDate} | تاریخ رأس چک: ${ras.rasDateShamsi} (${ras.durationSummary})`,
      landscape: true,
      metaPairs: [
        { label: 'تعداد فقره', value: `${toPersianDigits(ras.count)} فقره` },
        { label: 'جمع مبالغ', value: formatCurrency(ras.totalAmount, settings.currency) },
        { label: 'تاریخ مبدا', value: toPersianDigits(baseDate) },
        { label: 'مدت رأس (میانگین وزنی)', value: `${toPersianDigits(ras.weightedAverageDays.toFixed(1))} روز` },
        { label: 'تاریخ دقیق رأس چک', value: toPersianDigits(ras.rasDateShamsi) },
      ],
      columns: [
        { header: 'ردیف', key: 'rowNo', align: 'center' },
        { header: 'شماره چک', key: 'chequeNumber', align: 'center' },
        { header: 'تاریخ سررسید', key: 'dueDate', align: 'center' },
        { header: 'روز از مبدا', key: 'daysFromBase', align: 'center' },
        { header: `مبلغ (${settings.currency})`, key: 'amount', align: 'left', format: 'number' },
        { header: 'طرف‌حساب', key: 'contactName' },
        { header: 'بانک', key: 'bankName' },
        { header: 'وضعیت', key: 'statusLabel' },
      ],
      rows: ras.rows.map((item, idx) => ({
        rowNo: toPersianDigits(idx + 1),
        chequeNumber: item.cheque.chequeNumber,
        dueDate: item.cheque.dueDate,
        daysFromBase: toPersianDigits(item.daysFromBase),
        amount: item.cheque.amount,
        contactName: item.cheque.contactName,
        bankName: item.cheque.bankName,
        statusLabel: getChequeStatusLabel(item.cheque.status, item.cheque.type),
      })),
      totalsRow: {
        chequeNumber: `${toPersianDigits(ras.count)} فقره`,
        dueDate: `رأس: ${toPersianDigits(ras.rasDateShamsi)}`,
        daysFromBase: `${toPersianDigits(ras.roundedDays)} روز`,
        amount: ras.totalAmount,
      },
      footerNote: `جمع کل به حروف: ${numberToWordsPersian(Math.round(ras.totalAmount))} ${settings.currency} | بازه سررسیدها از ${ras.earliestDueDate} تا ${ras.latestDueDate}`,
    });
  };

  return (
    <div
      className="fixed inset-0 bg-black/55 backdrop-blur-[2px] z-50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl border border-[#E5E5DF] shadow-2xl w-full max-w-4xl max-h-[94dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#ECECE6] bg-[#FBFBF9] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#E9F4F2] text-[#0F5C52] flex items-center justify-center shrink-0">
              <Calculator className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-sm sm:text-base text-[#171717] truncate">
                گزارش چک‌های انتخاب‌شده و رأس‌گیری دقیق
              </h2>
              <p className="text-[11px] text-[#5C5C57] truncate">
                محاسبه میانگین وزنی سررسید، جمع مبالغ و تعداد فقره با انتخاب تاریخ مبدا
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#5C5C57] hover:bg-[#EFEFEA] transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-4">
          {/* Base Date Selector */}
          <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-semibold text-[#171717] flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#0F5C52]" />
                <span>تاریخ مبدا رأس‌گیری (شمسی):</span>
              </label>
              <input
                type="text"
                dir="ltr"
                value={baseDate}
                onChange={(e) => setBaseDate(e.target.value)}
                placeholder="1405/01/01"
                className="w-32 px-2.5 py-1.5 bg-white border border-[#DCDBD4] focus:border-[#0F5C52] rounded-lg text-xs font-mono font-bold tabular-nums text-center focus:outline-none"
              />
              {!ras.isValidBaseDate && (
                <span className="text-[11px] text-[#DC2626] font-semibold">
                  فرمت تاریخ نامعتبر (مثال: 1405/09/27)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBaseDate(todayShamsi)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EFEFEA] border border-[#DCDBD4] text-[11px] font-medium text-[#2E2E2B] flex items-center gap-1 transition"
              >
                <RotateCcw className="w-3 h-3" />
                <span>امروز ({todayShamsi})</span>
              </button>
              {ras.earliestDueDate && ras.earliestDueDate !== '-' && (
                <button
                  type="button"
                  onClick={() => setBaseDate(ras.earliestDueDate)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EFEFEA] border border-[#DCDBD4] text-[11px] font-medium text-[#2E2E2B] transition"
                >
                  اولین چک ({ras.earliestDueDate})
                </button>
              )}
              <button
                type="button"
                onClick={() => setBaseDate(firstMonthDay)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EFEFEA] border border-[#DCDBD4] text-[11px] font-medium text-[#2E2E2B] transition"
              >
                ابتدای ماه ({firstMonthDay})
              </button>
            </div>
          </div>

          {/* 4-Metric Ras Summary Strip */}
          <div className="bg-white border border-[#E5E5DF] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#ECECE6] overflow-hidden">
            <div className="p-3">
              <div className="text-[11px] text-[#5C5C57]">تعداد چک‌های انتخاب‌شده</div>
              <div className="text-lg font-extrabold text-[#171717] tabular-nums mt-0.5">
                {toPersianDigits(ras.count)} فقره
              </div>
              <div className="text-[10.5px] text-[#8A8A82] tabular-nums">
                بازه: {ras.earliestDueDate} تا {ras.latestDueDate}
              </div>
            </div>

            <div className="p-3">
              <div className="text-[11px] text-[#5C5C57]">جمع کل مبلغ چک‌ها</div>
              <div className="text-base sm:text-lg font-extrabold text-[#171717] tabular-nums mt-0.5 truncate">
                {formatCurrency(ras.totalAmount, settings.currency)}
              </div>
              <div className="text-[10.5px] text-[#5C5C57] truncate">
                {numberToWordsPersian(Math.round(ras.totalAmount))} {settings.currency}
              </div>
            </div>

            <div className="p-3">
              <div className="text-[11px] text-[#5C5C57]">مدت رأس نسبت به تاریخ مبدا</div>
              <div className="text-base sm:text-lg font-extrabold text-[#B45309] tabular-nums mt-0.5">
                {toPersianDigits(ras.weightedAverageDays.toFixed(1))} روز
              </div>
              <div className="text-[10.5px] text-[#5C5C57]">{ras.durationSummary}</div>
            </div>

            <div className="p-3 bg-[#ECF5F3]/50">
              <div className="text-[11px] text-[#0F5C52] font-semibold">تاریخ دقیق رأس چک</div>
              <div className="text-lg font-extrabold font-mono text-[#0F5C52] tabular-nums mt-0.5">
                {ras.isValidBaseDate ? ras.rasDateShamsi : '---'}
              </div>
              <div className="text-[10.5px] text-[#0F5C52]/80 tabular-nums">
                مبدا: {baseDate}
              </div>
            </div>
          </div>

          {/* Mobile-Fit & Pinch-Zoom Printable Table */}
          <PinchZoomReportWrapper minWidthPx={760}>
            <div className="border border-[#E5E5DF] rounded-xl overflow-hidden bg-white">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F7F7F5] text-[#5C5C57] font-semibold border-b border-[#E5E5DF]">
                  <tr>
                    <th className="py-2.5 px-2.5 text-center w-10">#</th>
                    <th className="py-2.5 px-3">شماره چک</th>
                    <th className="py-2.5 px-3 text-left">مبلغ ({settings.currency})</th>
                    <th className="py-2.5 px-3 text-center">تاریخ سررسید</th>
                    <th className="py-2.5 px-3 text-center">فاصله از مبدا</th>
                    <th className="py-2.5 px-3">طرف‌حساب</th>
                    <th className="py-2.5 px-3">بانک</th>
                    <th className="py-2.5 px-3">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {ras.rows.map((item, idx) => (
                    <tr key={item.cheque.id} className="hover:bg-[#FBFBF9]">
                      <td className="py-2 px-2.5 text-center text-[#8A8A82] tabular-nums">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-[#171717] tabular-nums whitespace-nowrap">
                        {item.cheque.chequeNumber}
                        {item.cheque.backNumber ? (
                          <span className="text-[10px] text-[#8A8A82] font-normal mr-1.5">
                            (پشت‌نمره {item.cheque.backNumber})
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 px-3 text-left font-mono font-bold text-[#171717] tabular-nums whitespace-nowrap">
                        {formatCurrency(item.cheque.amount, settings.currency)}
                      </td>
                      <td className="py-2 px-3 text-center font-mono font-semibold text-[#171717] tabular-nums whitespace-nowrap">
                        {item.cheque.dueDate}
                      </td>
                      <td
                        className={`py-2 px-3 text-center font-mono font-semibold tabular-nums whitespace-nowrap ${
                          item.daysFromBase < 0
                            ? 'text-[#DC2626]'
                            : item.daysFromBase === 0
                            ? 'text-[#B45309]'
                            : 'text-[#0F5C52]'
                        }`}
                      >
                        {item.daysFromBase > 0 ? '+' : ''}
                        {toPersianDigits(item.daysFromBase)} روز
                      </td>
                      <td className="py-2 px-3 font-medium text-[#171717] whitespace-nowrap">
                        {item.cheque.contactName}
                      </td>
                      <td className="py-2 px-3 text-[#5C5C57] whitespace-nowrap">
                        {item.cheque.bankName}
                      </td>
                      <td className="py-2 px-3 text-[#5C5C57] whitespace-nowrap">
                        {getChequeStatusLabel(item.cheque.status, item.cheque.type)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[#FBFBF9] border-t-2 border-[#E5E5DF] font-bold text-[#171717]">
                  <tr>
                    <td colSpan={2} className="py-2.5 px-3">
                      جمع کل ({toPersianDigits(ras.count)} فقره چک)
                    </td>
                    <td className="py-2.5 px-3 text-left font-mono tabular-nums text-[#0F5C52]">
                      {formatCurrency(ras.totalAmount, settings.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono tabular-nums text-[#0F5C52]">
                      رأس: {ras.rasDateShamsi}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono tabular-nums text-[#B45309]">
                      {toPersianDigits(ras.weightedAverageDays.toFixed(1))} روز
                    </td>
                    <td colSpan={3} className="py-2.5 px-3 text-[11px] font-medium text-[#5C5C57]">
                      به‌حروف: {numberToWordsPersian(Math.round(ras.totalAmount))} {settings.currency}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </PinchZoomReportWrapper>
        </div>

        {/* Footer Export Buttons */}
        <div className="px-4 py-3 border-t border-[#ECECE6] bg-[#FBFBF9] flex flex-wrap items-center justify-between gap-2 shrink-0 pb-safe">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!ras.isValidBaseDate || ras.count === 0}
              className="px-3.5 py-2 bg-white hover:bg-[#F2F2EE] border border-[#DCDBD4] rounded-xl text-xs font-semibold text-[#171717] flex items-center gap-1.5 transition disabled:opacity-40"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#0F5C52]" />
              <span>خروجی اکسل (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!ras.isValidBaseDate || ras.count === 0}
              className="px-3.5 py-2 bg-[#0F5C52] hover:bg-[#0B473F] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-40"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ / خروجی رسمی PDF</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-white hover:bg-[#F2F2EE] border border-[#DCDBD4] rounded-xl text-xs font-semibold text-[#5C5C57] transition"
          >
            بستن
          </button>
        </div>
      </div>
    </div>
  );
};
