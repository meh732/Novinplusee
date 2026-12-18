import React, { useState, useMemo } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { previewYearEndClosing } from '../../utils/yearEndClosing';
import { formatCurrency } from '../../utils/dateUtils';
import {
  Lock,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  FileSpreadsheet,
  Layers,
  X,
  TrendingUp,
  Scale,
  QrCode,
  AlertCircle,
} from 'lucide-react';
import { FinancialYearClosingSummary } from '../../types/accounting';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';

interface YearEndClosingModalProps {
  onClose: () => void;
}

export const YearEndClosingModal: React.FC<YearEndClosingModalProps> = ({ onClose }) => {
  const {
    settings,
    chartOfAccounts,
    vouchers,
    fabricLabels,
    dispatchOrders,
    closeFinancialYear,
  } = useAccounting();

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);
  const currentYear = settings.financialYear || '1404';
  const parsedYear = parseInt(currentYear, 10);
  const nextYearNumber = Number.isNaN(parsedYear) ? `${currentYear}-2` : String(parsedYear + 1);
  const [newYearName, setNewYearName] = useState(nextYearNumber);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [closingSummary, setClosingSummary] = useState<FinancialYearClosingSummary | null>(null);

  const preview = useMemo(
    () => previewYearEndClosing(chartOfAccounts, vouchers, fabricLabels, dispatchOrders),
    [chartOfAccounts, vouchers, fabricLabels, dispatchOrders]
  );

  const isProfitable = preview.netProfit >= 0;
  const canProceedClosing = preview.isTrialBalanced && preview.reservedBarcodesCount === 0;

  const handleExecuteYearEndClosing = () => {
    setErrorMessage(null);
    if (!newYearName.trim() || newYearName.trim() === currentYear) {
      setErrorMessage('لطفاً نام سال مالی جدید را متفاوت از سال مالی جاری وارد نمایید.');
      return;
    }

    setIsProcessing(true);
    try {
      const res = closeFinancialYear(currentYear, newYearName.trim());
      if (res.success) {
        setSuccessMessage(res.message);
        setClosingSummary(res.summary || null);
        setCurrentStep(4);
      } else {
        setErrorMessage(res.message);
      }
    } catch (err: any) {
      setErrorMessage('خطا در اجرای بستن سال مالی: ' + (err?.message || String(err)));
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-4xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#EFEFEA] flex items-center justify-between bg-[#FBFBF9] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-[#171717] text-sm flex items-center gap-2 flex-wrap">
                <span>بستن سال مالی استاندارد ایران و انتقال بارکدهای انبار</span>
                <span className="text-[#0F5C52] font-mono text-xs font-semibold">
                  • سال مالی {currentYear}
                </span>
              </h3>
              <p className="text-[11px] text-[#5C5C57] mt-0.5 truncate">
                بستن حساب‌های موقت به خلاصه سود و زیان (۸۰۱۰۱)، انتقال به سود انباشته (۴۰۲۰۱) و انتقال طاقه‌های موجود به سال جدید
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-[#EFEFEA] text-[#8A8A82] hover:text-[#171717] rounded-lg transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stepper Navigation */}
        <div className="px-4 sm:px-6 py-2.5 bg-[#FBFBF9]/70 border-b border-[#EFEFEA] flex items-center justify-between text-xs overflow-x-auto gap-2 shrink-0">
          {[
            { step: 1, num: '۱', label: 'کنترل تراز و بارکدها' },
            { step: 2, num: '۲', label: 'بستن حساب‌های موقت' },
            { step: 3, num: '۳', label: 'اختتامیه و انتقال به سال جدید' },
            { step: 4, num: '✓', label: 'پایان و سال جدید' },
          ].map((item, idx) => (
            <React.Fragment key={item.step}>
              {idx > 0 && <div className="w-6 sm:w-8 h-px bg-[#E5E5DF] shrink-0" />}
              <div
                className={`flex items-center gap-1.5 font-semibold shrink-0 ${
                  currentStep >= item.step
                    ? item.step === 4
                      ? 'text-[#15803D]'
                      : 'text-[#0F5C52]'
                    : 'text-[#8A8A82]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                    currentStep >= item.step
                      ? item.step === 4
                        ? 'bg-[#15803D] text-white'
                        : 'bg-[#0F5C52] text-white'
                      : 'bg-[#EFEFEA] text-[#8A8A82]'
                  }`}
                >
                  {item.num}
                </span>
                <span>{item.label}</span>
              </div>
            </React.Fragment>
          ))}
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain flex-1 min-h-0 text-xs space-y-4">
          {errorMessage && (
            <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* STEP 1 */}
          {currentStep === 1 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl p-3.5 flex items-start gap-3">
                <Scale className="w-5 h-5 text-[#0F5C52] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-bold text-[#171717] text-xs">
                    گام اول: کنترل موازنه دفاتر، سود و زیان و وضعیت بارکدهای انبار سال {currentYear}
                  </h4>
                  <p className="text-[11px] text-[#5C5C57] leading-relaxed">
                    تمام اسناد دوبل، ترازنامه (دارایی‌ها = بدهی‌ها + حقوق مالکانه + سود دوره) و بارکدهای موجود در انبار بررسی می‌شوند.
                  </p>
                </div>
              </div>

              {/* Status Summary Strip */}
              <div className="bg-white border border-[#E5E5DF] rounded-xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#EFEFEA]">
                <div className="p-3.5 space-y-1">
                  <span className="text-[#8A8A82] text-[11px]">وضعیت موازنه دفاتر و ترازنامه</span>
                  {preview.isTrialBalanced && preview.balanceSheet.isBalanced ? (
                    <div className="flex items-center gap-1.5 font-bold text-[#15803D]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>کاملاً تراز (اختلاف = ۰)</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 font-bold text-[#B91C1C]">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        ناتراز (اختلاف: {formatCurrency(preview.trialDifference || preview.balanceSheet.difference, settings.currency)})
                      </span>
                    </div>
                  )}
                  <span className="text-[10px] text-[#8A8A82] font-mono tabular-nums block">
                    دارایی کل: {formatCurrency(preview.balanceSheet.totalAssets, settings.currency)}
                  </span>
                </div>

                <div className="p-3.5 space-y-1">
                  <span className="text-[#8A8A82] text-[11px]">جمع حساب‌های موقت بستانکار</span>
                  <div className="font-mono font-bold text-[#171717] text-sm tabular-nums">
                    {formatCurrency(preview.totalTemporaryCredits, settings.currency)}
                  </div>
                  <span className="text-[10px] text-[#8A8A82] block">
                    {preview.temporaryCreditAccounts.length} سرفصل (درآمدها و تخفیفات خرید)
                  </span>
                </div>

                <div className="p-3.5 space-y-1">
                  <span className="text-[#8A8A82] text-[11px]">جمع حساب‌های موقت بدهکار</span>
                  <div className="font-mono font-bold text-[#B91C1C] text-sm tabular-nums">
                    {formatCurrency(preview.totalTemporaryDebits, settings.currency)}
                  </div>
                  <span className="text-[10px] text-[#8A8A82] block">
                    {preview.temporaryDebitAccounts.length} سرفصل (COGS، برگشتی‌ها و هزینه‌ها)
                  </span>
                </div>
              </div>

              {/* Net Profit Card */}
              <div
                className={`p-3.5 rounded-xl border ${
                  isProfitable ? 'bg-[#ECF5F3] border-[#C6E2DC]' : 'bg-[#FEF2F2] border-[#FECACA]'
                } flex items-center justify-between gap-3`}
              >
                <div className="flex items-center gap-2.5">
                  <TrendingUp className={`w-5 h-5 shrink-0 ${isProfitable ? 'text-[#0F5C52]' : 'text-[#B91C1C]'}`} />
                  <div>
                    <div className="font-bold text-[#171717] text-xs">
                      {isProfitable ? 'سود خالص عملکرد سال مالی (انتقال به ۴۰۲۰۱)' : 'زیان خالص عملکرد سال مالی (انتقال به ۴۰۲۰۱)'}
                    </div>
                    <div className="text-[11px] text-[#5C5C57]">
                      بستن از طریق خلاصه سود و زیان (۸۰۱۰۱) به سود/زیان انباشته سنواتی (۴۰۲۰۱)
                    </div>
                  </div>
                </div>
                <div
                  className={`text-sm sm:text-base font-mono font-bold tabular-nums shrink-0 ${
                    isProfitable ? 'text-[#0F5C52]' : 'text-[#B91C1C]'
                  }`}
                >
                  {formatCurrency(Math.abs(preview.netProfit), settings.currency)}
                </div>
              </div>

              {/* Barcode Carryover Preview Card */}
              <div className="bg-white border border-[#E5E5DF] rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 font-bold text-[#171717]">
                  <QrCode className="w-4 h-4 text-[#0F5C52]" />
                  <span>وضعیت انتقال بارکدهای پارچه (طاقه / کامپکت) به سال مالی جدید</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="p-2.5 rounded-lg bg-[#ECF5F3]/70 border border-[#C6E2DC]">
                    <span className="text-[10px] text-[#5C5C57] block">موجود در انبار (منتقل به سال جدید)</span>
                    <span className="font-mono font-bold text-[#0F5C52] text-sm tabular-nums mt-0.5 block">
                      {preview.inStockBarcodesCount} بارکد ({preview.inStockBarcodesKg} kg)
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#F7F7F5] border border-[#E5E5DF]">
                    <span className="text-[10px] text-[#5C5C57] block">فروخته‌شده (بایگانی و قفل دائم یک‌بارمصرف)</span>
                    <span className="font-mono font-bold text-[#5C5C57] text-sm tabular-nums mt-0.5 block">
                      {preview.dispatchedBarcodesCount} بارکد ({preview.dispatchedBarcodesKg} kg)
                    </span>
                  </div>
                  <div
                    className={`p-2.5 rounded-lg border ${
                      preview.reservedBarcodesCount > 0
                        ? 'bg-[#FEF2F2] border-[#FECACA]'
                        : 'bg-[#FBFBF9] border-[#EFEFEA]'
                    }`}
                  >
                    <span className="text-[10px] text-[#5C5C57] block">رزرو در حواله‌های نیمه‌تمام</span>
                    <span
                      className={`font-mono font-bold text-sm tabular-nums mt-0.5 block ${
                        preview.reservedBarcodesCount > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                      }`}
                    >
                      {preview.reservedBarcodesCount} بارکد
                    </span>
                  </div>
                </div>
                {preview.reservedBarcodesCount > 0 && (
                  <div className="text-[11px] text-[#B91C1C] font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      پیش از بستن سال مالی باید {preview.reservedBarcodesCount} طاقه رزروشده در حواله‌های در حال اسکن را نهایی یا لغو نمایید.
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 2 */}
          {currentStep === 2 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl p-3.5 space-y-1.5">
                <div className="font-bold text-[#171717] text-xs flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-[#0F5C52]" />
                  <span>پیش‌نمایش سند بستن کلیه حساب‌های موقت به خلاصه سود و زیان (۸۰۱۰۱)</span>
                </div>
                <p className="text-[11px] text-[#5C5C57] leading-relaxed">
                  تمامی حساب‌های گروه ۵، ۶ و ۷ (از جمله برگشت از فروش، تخفیفات، تعدیلات انبارگردانی، بهای تمام‌شده و هزینه‌ها) صفر شده و سود/زیان خالص دقیق به ۴۰۲۰۱ منتقل می‌شود.
                </p>
              </div>

              <div className="border border-[#E5E5DF] rounded-xl overflow-hidden">
                <PinchZoomReportWrapper contentMinWidth={680}>
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#FBFBF9] text-[#5C5C57] font-semibold border-b border-[#EFEFEA]">
                      <tr>
                        <th className="p-2.5 w-10 text-center">ردیف</th>
                        <th className="p-2.5">کد و عنوان سرفصل موقت</th>
                        <th className="p-2.5 w-36 text-left">بدهکار ({settings.currency})</th>
                        <th className="p-2.5 w-36 text-left">بستانکار ({settings.currency})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEFEA] font-mono tabular-nums">
                      {preview.temporaryCreditAccounts.map((acc, i) => (
                        <tr key={acc.code} className="hover:bg-[#FBFBF9]">
                          <td className="p-2.5 text-center text-[#8A8A82]">{i + 1}</td>
                          <td className="p-2.5 text-[#171717] font-sans font-medium">
                            <span className="text-[#0F5C52] font-mono font-semibold ml-1.5">{acc.code}</span>
                            <span>{acc.title}</span>
                          </td>
                          <td className="p-2.5 text-left font-bold text-[#171717]">
                            {formatCurrency(acc.finalCredit, settings.currency)}
                          </td>
                          <td className="p-2.5 text-left text-[#8A8A82]">۰</td>
                        </tr>
                      ))}
                      {preview.temporaryDebitAccounts.map((acc, i) => (
                        <tr key={acc.code} className="hover:bg-[#FBFBF9]">
                          <td className="p-2.5 text-center text-[#8A8A82]">
                            {preview.temporaryCreditAccounts.length + i + 1}
                          </td>
                          <td className="p-2.5 text-[#171717] font-sans font-medium">
                            <span className="text-[#B91C1C] font-mono font-semibold ml-1.5">{acc.code}</span>
                            <span>{acc.title}</span>
                          </td>
                          <td className="p-2.5 text-left text-[#8A8A82]">۰</td>
                          <td className="p-2.5 text-left font-bold text-[#171717]">
                            {formatCurrency(acc.finalDebit, settings.currency)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#ECF5F3] font-bold">
                        <td className="p-2.5 text-center text-[#0F5C52]">★</td>
                        <td className="p-2.5 text-[#171717] font-sans">
                          <span className="text-[#0F5C52] font-mono ml-1.5">80101 ← 40201</span>
                          <span>خلاصه سود و زیان ← انتقال به سود و زیان انباشته سنواتی</span>
                        </td>
                        <td className="p-2.5 text-left text-[#B91C1C]">
                          {!isProfitable ? formatCurrency(Math.abs(preview.netProfit), settings.currency) : '۰'}
                        </td>
                        <td className="p-2.5 text-left text-[#0F5C52]">
                          {isProfitable ? formatCurrency(preview.netProfit, settings.currency) : '۰'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </PinchZoomReportWrapper>
              </div>
            </div>
          )}

          {/* STEP 3 */}
          {currentStep === 3 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl p-3.5 space-y-1.5">
                <div className="font-bold text-[#171717] text-xs flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#0F5C52]" />
                  <span>تنظیم سال مالی جدید و اجرای قطعی بستن حساب‌ها و انتقال بارکدها</span>
                </div>
                <p className="text-[11px] text-[#5C5C57] leading-relaxed">
                  سند اختتامیه سال {currentYear} تمام حساب‌های دائمی را بدون هیچ اختلافی می‌بندد و سند افتتاحیه شماره ۱ سال {newYearName} با مانده دقیق دارایی‌ها، بدهی‌ها، سرمایه و سود انباشته صادر می‌شود.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#FBFBF9] p-4 rounded-xl border border-[#E5E5DF]">
                <div>
                  <label className="ledger-label">نام سال مالی جدید</label>
                  <input
                    type="text"
                    value={newYearName}
                    onChange={(e) => setNewYearName(e.target.value)}
                    className="ledger-input font-mono font-bold text-center"
                    required
                  />
                </div>
                <div className="flex flex-col justify-center">
                  <span className="text-[11px] text-[#5C5C57] font-semibold">اقدامات قطعی و استاندارد:</span>
                  <ul className="text-[11px] text-[#171717] space-y-1 mt-1.5 list-disc list-inside">
                    <li>بستن حساب‌های موقت به ۸۰۱۰۱ و انتقال سود خالص به ۴۰۲۰۱</li>
                    <li>صدور سند اختتامیه سال {currentYear} و بایگانی اسناد آن</li>
                    <li>صدور سند افتتاحیه تراز شماره ۱ در سال مالی {newYearName}</li>
                    <li>
                      انتقال <strong>{preview.inStockBarcodesCount} بارکد موجود در انبار</strong> ({preview.inStockBarcodesKg} kg) به سال {newYearName} و قفل دائم {preview.dispatchedBarcodesCount} بارکد فروخته‌شده
                    </li>
                  </ul>
                </div>
              </div>

              <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3.5 flex items-start gap-2.5 text-[#92400E]">
                <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  <strong>اطمینان کامل:</strong> پیش از بستن سال، یک نسخه پشتیبان خودکار در آرشیو ذخیره می‌شود تا در هر زمان قابل بررسی باشد.
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: SUCCESS */}
          {currentStep === 4 && (
            <div className="py-6 text-center space-y-4 animate-in fade-in duration-200">
              <div className="w-14 h-14 bg-[#ECF5F3] text-[#0F5C52] rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h4 className="font-bold text-[#171717] text-base">عملیات بستن سال مالی با موفقیت انجام شد</h4>
                <p className="text-xs text-[#5C5C57] max-w-lg mx-auto leading-relaxed">
                  {successMessage || `سال مالی ${currentYear} بسته شد و سال مالی ${newYearName} آغاز گردید.`}
                </p>
              </div>

              {closingSummary && (
                <div className="max-w-lg mx-auto grid grid-cols-2 sm:grid-cols-3 gap-2 text-right">
                  <div className="p-2.5 rounded-xl bg-[#FBFBF9] border border-[#EFEFEA]">
                    <span className="text-[10px] text-[#8A8A82] block">سود/زیان منتقل‌شده</span>
                    <span className="font-mono font-bold text-[#0F5C52] tabular-nums">
                      {formatCurrency(closingSummary.netProfit, settings.currency)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FBFBF9] border border-[#EFEFEA]">
                    <span className="text-[10px] text-[#8A8A82] block">بارکدهای منتقل‌شده</span>
                    <span className="font-mono font-bold text-[#171717] tabular-nums">
                      {closingSummary.transferredBarcodesCount} عدد ({closingSummary.transferredBarcodesKg} kg)
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FBFBF9] border border-[#EFEFEA] col-span-2 sm:col-span-1">
                    <span className="text-[10px] text-[#8A8A82] block">بارکدهای فروخته‌شده قفل‌شده</span>
                    <span className="font-mono font-bold text-[#5C5C57] tabular-nums">
                      {closingSummary.archivedSoldBarcodesCount} عدد
                    </span>
                  </div>
                </div>
              )}

              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-6 py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold transition"
                >
                  ورود به سال مالی جدید {newYearName}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        {currentStep < 4 && (
          <div className="px-4 sm:px-5 py-3 border-t border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between shrink-0 pb-safe">
            {currentStep > 1 ? (
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setCurrentStep((prev) => (prev - 1) as 1 | 2 | 3);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#E5E5DF] text-[#5C5C57] hover:bg-[#F7F7F5] rounded-xl text-xs font-semibold transition"
              >
                <ArrowRight className="w-4 h-4" />
                <span>مرحله قبل</span>
              </button>
            ) : (
              <div />
            )}

            {currentStep < 3 ? (
              <button
                type="button"
                disabled={currentStep === 1 && !canProceedClosing}
                onClick={() => {
                  setErrorMessage(null);
                  setCurrentStep((prev) => (prev + 1) as 2 | 3);
                }}
                className="flex items-center gap-1.5 px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold transition disabled:opacity-45"
              >
                <span>مرحله بعد</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={isProcessing || !canProceedClosing}
                onClick={handleExecuteYearEndClosing}
                className="flex items-center gap-1.5 px-5 py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold transition disabled:opacity-45"
              >
                <Lock className="w-4 h-4" />
                <span>{isProcessing ? 'در حال بستن سال و انتقال بارکدها...' : 'تایید نهایی و بستن سال مالی'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
