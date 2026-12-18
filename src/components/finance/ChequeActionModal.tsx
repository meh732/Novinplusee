import React, { useState } from 'react';
import {
  X,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Building2,
  Calendar,
  AlertCircle,
  Landmark,
  Forward,
  User,
} from 'lucide-react';
import { useAccounting } from '../../context/AccountingContext';
import { ChequeRecord } from '../../types/accounting';
import { getCurrentShamsiDate, formatCurrency } from '../../utils/dateUtils';
import { formatSayadId } from '../../utils/chequeUtils';

export type ChequeLifecycleAction = 'deposit' | 'pass' | 'endorse' | 'bounce' | 'return';

interface ChequeActionModalProps {
  cheque: ChequeRecord;
  action: ChequeLifecycleAction;
  onClose: () => void;
  onCompleted?: (message: string) => void;
}

const BOUNCE_REASON_PRESETS = [
  'کسری موجودی حساب',
  'عدم تطابق امضا',
  'عدم ثبت یا تایید در سامانه صیاد',
  'مسدودی حساب صادرکننده',
];

export const ChequeActionModal: React.FC<ChequeActionModalProps> = ({
  cheque,
  action,
  onClose,
  onCompleted,
}) => {
  const {
    bankAccounts,
    contacts,
    settings,
    depositCheque,
    endorseCheque,
    passCheque,
    bounceCheque,
    returnCheque,
  } = useAccounting();

  const banksOnly = bankAccounts.filter((b) => b.type === 'bank' && b.isActive);
  const cashboxesOnly = bankAccounts.filter((b) => b.type === 'cash' && b.isActive);
  const activeAccounts = bankAccounts.filter((b) => b.isActive);
  const defaultBank =
    cheque.depositedBankId ||
    cheque.bankAccountId ||
    banksOnly[0]?.id ||
    activeAccounts[0]?.id ||
    bankAccounts[0]?.id ||
    '';

  const [date, setDate] = useState(getCurrentShamsiDate());
  const [selectedBankId, setSelectedBankId] = useState(defaultBank);
  const [selectedContactId, setSelectedContactId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const selectedTargetAcc = bankAccounts.find((b) => b.id === selectedBankId);
  const isTargetCash = selectedTargetAcc?.type === 'cash';

  const isReceive = cheque.type === 'receive';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (action === 'deposit') {
      if (!selectedBankId) {
        setError('لطفاً حساب بانکی که چک به آن خوابانده می‌شود را انتخاب کنید.');
        return;
      }
      const ok = depositCheque(cheque.id, selectedBankId, date);
      if (!ok) {
        setError('امکان خواباندن این چک به حساب وجود ندارد.');
        return;
      }
      onCompleted?.(`چک شماره ${cheque.chequeNumber} به حساب خوابانده شد و سند جریان وصول (۱۰۲۰۲) صادر گردید.`);
      onClose();
      return;
    }

    if (action === 'endorse') {
      if (!selectedContactId) {
        setError('لطفاً طرف‌حسابی که چک به او خرج (واگذار) می‌شود را انتخاب کنید.');
        return;
      }
      const ok = endorseCheque(cheque.id, selectedContactId, date, reason.trim() || undefined);
      if (!ok) {
        setError('امکان خرج کردن این چک وجود ندارد.');
        return;
      }
      const targetName = contacts.find((c) => c.id === selectedContactId)?.name || '';
      onCompleted?.(`چک شماره ${cheque.chequeNumber} به «${targetName}» خرج شد و سند حسابداری صادر گردید.`);
      onClose();
      return;
    }

    if (action === 'pass') {
      if (!selectedBankId) {
        setError('لطفاً حساب بانکی یا صندوق جهت وصول / پاس شدن چک را انتخاب کنید.');
        return;
      }
      const ok = passCheque(cheque.id, selectedBankId, date);
      if (!ok) {
        setError('امکان ثبت وصول برای این چک وجود ندارد.');
        return;
      }
      onCompleted?.(
        isReceive
          ? `چک دریافتی ${cheque.chequeNumber} وصول و به ${selectedTargetAcc?.title || (isTargetCash ? 'صندوق' : 'حساب بانکی')} واریز شد.`
          : `چک صادره ${cheque.chequeNumber} پاس و از ${selectedTargetAcc?.title || (isTargetCash ? 'صندوق' : 'حساب بانکی')} کسر شد.`
      );
      onClose();
      return;
    }

    if (action === 'bounce') {
      const ok = bounceCheque(cheque.id, date, reason.trim() || undefined);
      if (!ok) {
        setError('امکان ثبت برگشت برای این چک وجود ندارد.');
        return;
      }
      onCompleted?.(`چک شماره ${cheque.chequeNumber} برگشت ثبت شد و سند احیای حساب طرف‌حساب صادر گردید.`);
      onClose();
      return;
    }

    if (action === 'return') {
      const ok = returnCheque(cheque.id, date);
      if (!ok) {
        setError('امکان استرداد این چک وجود ندارد.');
        return;
      }
      onCompleted?.(`چک شماره ${cheque.chequeNumber} مسترد و سند آن تسویه شد.`);
      onClose();
    }
  };

  const configMap: Record<
    ChequeLifecycleAction,
    {
      title: string;
      subtitle: string;
      icon: React.ReactNode;
      iconBg: string;
      btnLabel: string;
      btnClass: string;
      voucherHint: string;
    }
  > = {
    deposit: {
      title: 'خواباندن چک به حساب بانکی',
      subtitle: 'انتقال از چک‌های نزد صندوق به جریان وصول بانک',
      icon: <Landmark className="w-5 h-5" />,
      iconBg: 'bg-[#EBF4FF] text-[#1D4ED8]',
      btnLabel: 'ثبت خواباندن به حساب',
      btnClass: 'bg-[#1D4ED8] hover:bg-[#1E40AF]',
      voucherHint:
        'سند خودکار: بدهکار «۱۰۲۰۲ — چک‌های در جریان وصول نزد بانک‌ها» / بستانکار «۱۰۲۰۱ — چک‌های دریافتی نزد صندوق».',
    },
    pass: {
      title: isReceive ? 'وصول قطعی چک دریافتی (بانک یا صندوق)' : 'پاس شدن چک صادره کارفرما',
      subtitle: isReceive
        ? 'واریز وجه چک به موجودی حساب بانکی یا صندوق انتخابی'
        : 'برداشت وجه چک از حساب بانکی یا صندوق و تسویه اسناد پرداختنی',
      icon: <CheckCircle2 className="w-5 h-5" />,
      iconBg: 'bg-[#E9F4F2] text-[#0F5C52]',
      btnLabel: isReceive ? (isTargetCash ? 'تایید وصول به صندوق' : 'تایید وصول و واریز به بانک') : 'تایید پاس شدن چک',
      btnClass: 'bg-[#0F5C52] hover:bg-[#0B473F]',
      voucherHint: isReceive
        ? cheque.status === 'deposited'
          ? `سند خودکار: بدهکار «${isTargetCash ? '۱۰۱۰۱ — صندوق' : '۱۰۱۰۲ — حساب‌های بانکی'}» / بستانکار «۱۰۲۰۲ — چک‌های در جریان وصول».`
          : `سند خودکار: بدهکار «${isTargetCash ? '۱۰۱۰۱ — صندوق' : '۱۰۱۰۲ — حساب‌های بانکی'}» / بستانکار «۱۰۲۰۱ — چک‌های دریافتی نزد صندوق».`
        : `سند خودکار: بدهکار «۳۰۲۰۱ — چک‌های پرداختنی» / بستانکار «${isTargetCash ? '۱۰۱۰۱ — صندوق' : '۱۰۱۰۲ — حساب‌های بانکی'}».`,
    },
    endorse: {
      title: 'خرج کردن (واگذاری) چک به شخص ثالث',
      subtitle: 'انتقال چک دریافتی مشتری جهت تسویه بدهی به تامین‌کننده یا شخص دیگر',
      icon: <Forward className="w-5 h-5" />,
      iconBg: 'bg-[#F3E8FF] text-[#7E22CE]',
      btnLabel: 'تایید خرج کردن چک',
      btnClass: 'bg-[#7E22CE] hover:bg-[#6B21A8]',
      voucherHint:
        'سند خودکار: بدهکار «سرفصل طرف‌حساب گیرنده چک» / بستانکار «۱۰۲۰۱ — چک‌های دریافتی نزد صندوق».',
    },
    bounce: {
      title: 'ثبت برگشت / واخواست چک به سرفصل اصلی',
      subtitle: 'بازگشت خودکار به همان سرفصلی که هنگام دریافت/صدور چک ثبت شده است',
      icon: <XCircle className="w-5 h-5" />,
      iconBg: 'bg-[#FEF2F2] text-[#DC2626]',
      btnLabel: 'ثبت برگشت چک و صدور سند',
      btnClass: 'bg-[#DC2626] hover:bg-[#B91C1C]',
      voucherHint: isReceive
        ? `سند خودکار دقیق: بدهکار «سرفصل ثبت اولیه ${cheque.sourceAccountCode ? `(${cheque.sourceAccountCode}) ` : ''}— ${cheque.contactName}» / بستانکار «${
            cheque.status === 'deposited'
              ? '۱۰۲۰۲ — در جریان وصول'
              : cheque.status === 'endorsed'
              ? `۳۰۱۰۱ — ${cheque.endorsedToContactName || 'گیرنده خرج'}`
              : '۱۰۲۰۱ — نزد صندوق'
          }».`
        : `سند خودکار دقیق: بدهکار «۳۰۲۰۱ — چک‌های پرداختنی» / بستانکار «سرفصل ثبت اولیه ${cheque.sourceAccountCode ? `(${cheque.sourceAccountCode}) ` : ''}— ${cheque.contactName}».`,
    },
    return: {
      title: 'استرداد لاشه چک به طرف‌حساب',
      subtitle: 'ابطال جریان چک و بازگرداندن خودکار به سرفصل دریافت اولیه',
      icon: <RotateCcw className="w-5 h-5" />,
      iconBg: 'bg-[#F4F4F0] text-[#40403C]',
      btnLabel: 'تایید استرداد چک',
      btnClass: 'bg-[#2E2E2B] hover:bg-[#171717]',
      voucherHint:
        'سند اولیه چک مستقل حذف و برای چک فاکتور، سند معکوس دقیقاً در همان سرفصل ثبت اولیه صادر می‌شود.',
    },
  };

  const cfg = configMap[action];
  const sayadFormatted = formatSayadId(cheque.sayadId || cheque.sayadNumber);

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl border border-[#E5E5DF] w-full max-w-md max-h-[94dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-[#ECECE6] bg-[#FBFBF9] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${cfg.iconBg}`}>
              {cfg.icon}
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-sm text-[#171717] truncate">{cfg.title}</h2>
              <p className="text-[11px] text-[#5C5C57] truncate">{cfg.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#5C5C57] hover:bg-[#EFEFEA] transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form id="cheque-action-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-4">
          {error && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Cheque Summary Strip */}
          <div className="p-3.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#5C5C57]">شماره چک / بانک</span>
              <span className="font-bold text-[#171717] tabular-nums">
                {cheque.chequeNumber} · {cheque.bankName}
              </span>
            </div>
            {sayadFormatted && (
              <div className="flex items-center justify-between">
                <span className="text-[#5C5C57]">شناسه صیاد</span>
                <span className="font-mono text-[11px] text-[#2E2E2B] tabular-nums" dir="ltr">
                  {sayadFormatted}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-[#5C5C57]">طرف‌حساب</span>
              <span className="font-semibold text-[#171717]">{cheque.contactName}</span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-[#ECECE6]">
              <span className="text-[#5C5C57]">مبلغ · سررسید</span>
              <span className="font-bold text-[#0F5C52] tabular-nums">
                {formatCurrency(cheque.amount, settings.currency)} · {cheque.dueDate}
              </span>
            </div>
          </div>

          {/* Bank (or Bank + Cashbox for Pass) selector */}
          {(action === 'deposit' || action === 'pass') && (
            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-[#5C5C57]" />
                <span>
                  {action === 'deposit'
                    ? 'حساب بانکی جهت خواباندن چک (در جریان وصول)'
                    : isReceive
                    ? 'حساب بانکی یا صندوق جهت وصول وجه چک'
                    : 'حساب بانکی یا صندوق جهت پرداخت وجه چک'}{' '}
                  <span className="text-[#DC2626]">*</span>
                </span>
              </label>
              <select
                value={selectedBankId}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none"
                required
              >
                <option value="">
                  {action === 'deposit' ? '-- انتخاب حساب بانکی --' : '-- انتخاب بانک یا صندوق --'}
                </option>
                {action === 'deposit' ? (
                  (banksOnly.length > 0 ? banksOnly : bankAccounts).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} {b.bankName ? `(${b.bankName})` : ''}
                    </option>
                  ))
                ) : (
                  <>
                    {banksOnly.length > 0 && (
                      <optgroup label="حساب‌های بانکی (سرفصل ۱۰۱۰۲)">
                        {banksOnly.map((b) => (
                          <option key={b.id} value={b.id}>
                            بانک: {b.title} {b.bankName ? `(${b.bankName})` : ''}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {cashboxesOnly.length > 0 && (
                      <optgroup label="صندوق‌ها و تنخواه (سرفصل ۱۰۱۰۱)">
                        {cashboxesOnly.map((c) => (
                          <option key={c.id} value={c.id}>
                            صندوق: {c.title}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {banksOnly.length === 0 &&
                      cashboxesOnly.length === 0 &&
                      bankAccounts.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.title}
                        </option>
                      ))}
                  </>
                )}
              </select>
            </div>
          )}

          {/* Target Contact selector for Endorse */}
          {action === 'endorse' && (
            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-[#5C5C57]" />
                <span>
                  خرج (واگذاری) چک در وجه چه طرف‌حسابی؟ <span className="text-[#DC2626]">*</span>
                </span>
              </label>
              <select
                value={selectedContactId}
                onChange={(e) => setSelectedContactId(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none"
                required
              >
                <option value="">-- انتخاب تامین‌کننده / طرف‌حساب --</option>
                {contacts
                  .filter((c) => c.id !== cheque.contactId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.companyName ? `(${c.companyName})` : ''}
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Operation Date */}
          <div>
            <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-[#5C5C57]" />
              <span>تاریخ عملیات (شمسی)</span>
            </label>
            <input
              type="text"
              dir="ltr"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2.5 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-sm font-mono tabular-nums text-left focus:bg-white focus:border-[#0F5C52] focus:outline-none"
              required
            />
          </div>

          {/* Reason / Notes for Bounce or Endorse */}
          {(action === 'bounce' || action === 'endorse') && (
            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5">
                {action === 'bounce' ? 'علت برگشت چک' : 'توضیحات خرج چک (اختیاری)'}
              </label>
              {action === 'bounce' && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {BOUNCE_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setReason(preset)}
                      className={`px-2 py-1 rounded-lg text-[11px] border transition ${
                        reason === preset
                          ? 'bg-[#FEF2F2] border-[#FCA5A5] text-[#B91C1C] font-semibold'
                          : 'bg-[#FBFBF9] border-[#E5E5DF] text-[#5C5C57] hover:bg-[#F2F2EE]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              )}
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  action === 'bounce'
                    ? 'مثلاً کسری موجودی یا مغایرت صیادی...'
                    : 'مثلاً بابت تسویه فاکتور خرید پارچه...'
                }
                className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none"
              />
            </div>
          )}

          {/* Accounting Voucher Preview Note */}
          <div className="p-3 bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl text-[11px] text-[#5C5C57] leading-relaxed">
            {cfg.voucherHint}
          </div>
        </form>

        {/* Sticky Footer */}
        <div className="px-4 py-3 border-t border-[#ECECE6] bg-[#FBFBF9] flex items-center justify-end gap-2 shrink-0 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs sm:text-sm font-medium text-[#5C5C57] bg-white hover:bg-[#F2F2EE] border border-[#DCDBD4] rounded-xl transition whitespace-nowrap"
          >
            انصراف
          </button>
          <button
            type="submit"
            form="cheque-action-form"
            className={`px-4 py-2 text-xs sm:text-sm font-semibold text-white rounded-xl transition whitespace-nowrap ${cfg.btnClass}`}
          >
            {cfg.btnLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
