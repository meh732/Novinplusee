import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import {
  getCurrentShamsiDate,
  formatNumberWithCommas,
  parseNumberFromInput,
  numberToWordsPersian,
} from '../../utils/dateUtils';
import { X, CheckCircle2, AlertCircle } from 'lucide-react';

interface TransferModalProps {
  onClose: () => void;
}

export const TransferModal: React.FC<TransferModalProps> = ({ onClose }) => {
  const { bankAccounts, addFinancialTransaction, settings } = useAccounting();

  const [date, setDate] = useState<string>(getCurrentShamsiDate());
  const [sourceAccountId, setSourceAccountId] = useState<string>(bankAccounts[0]?.id || '');
  const [destinationAccountId, setDestinationAccountId] = useState<string>(
    bankAccounts.length > 1 ? bankAccounts[1]?.id : bankAccounts[0]?.id || ''
  );
  const [amountInput, setAmountInput] = useState<string>('');
  const [trackingNumber, setTrackingNumber] = useState<string>('');
  const [title, setTitle] = useState<string>('انتقال داخلی بین حساب‌ها');
  const [description, setDescription] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const numericAmount = parseNumberFromInput(amountInput);
  const sourceAccount = bankAccounts.find((b) => b.id === sourceAccountId);
  const destAccount = bankAccounts.find((b) => b.id === destinationAccountId);

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    const raw = e.target.value;
    const num = parseNumberFromInput(raw);
    setAmountInput(num > 0 ? formatNumberWithCommas(num) : raw);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (numericAmount <= 0) {
      setErrorMsg('لطفاً مبلغ معتبر بزرگتر از صفر وارد کنید.');
      return;
    }

    if (sourceAccountId === destinationAccountId) {
      setErrorMsg('حساب مبدا و حساب مقصد نمی‌توانند یکسان باشند.');
      return;
    }

    const srcTitle = sourceAccount ? sourceAccount.title : 'حساب مبدا';
    const destTitle = destAccount ? destAccount.title : 'حساب مقصد';

    addFinancialTransaction({
      type: 'transfer',
      date,
      amount: numericAmount,
      title: title.trim() || 'انتقال وجه داخلی',
      description: description.trim() || `انتقال داخلی از ${srcTitle} به ${destTitle}`,
      sourceAccountId,
      sourceAccountTitle: srcTitle,
      destinationAccountId,
      destinationAccountTitle: destTitle,
      paymentMethod: 'bank',
      trackingNumber: trackingNumber.trim(),
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 bg-neutral-950/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] flex flex-col border border-[#E5E5DF] overflow-hidden pb-safe">
        <div className="px-5 py-4 border-b border-[#EFEFEA] flex items-start justify-between gap-4 shrink-0">
          <div>
            <h3 className="font-bold text-base text-[#171717]">انتقال وجه بین حساب‌ها</h3>
            <p className="text-xs text-[#5C5C57] mt-0.5">
              جابه‌جایی نقدینگی بین بانک‌ها و صندوق‌های داخلی شرکت
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="p-2 rounded-lg text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto flex-1 divide-y divide-[#EFEFEA]">
          {errorMsg && (
            <div className="px-5 py-3 bg-[#FEF2F2] text-[#B91C1C] flex items-center gap-2 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="p-5 space-y-4">
            <div className="text-xs font-bold text-[#0F5C52]">۱. مبلغ انتقال</div>
            <div>
              <label className="ledger-label">
                مبلغ ({settings.currency}) <span className="text-[#B91C1C]">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  value={amountInput}
                  onChange={handleAmountChange}
                  placeholder="مثلاً ۱۰,۰۰۰,۰۰۰"
                  dir="ltr"
                  autoFocus
                  className="ledger-input !py-3 !text-xl !font-bold font-mono text-left"
                  required
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-[#8A8A82]">
                  {settings.currency}
                </span>
              </div>
              {numericAmount > 0 && (
                <p className="text-xs text-[#0F5C52] font-medium mt-1.5">
                  حروف: {numberToWordsPersian(numericAmount)} {settings.currency}
                </p>
              )}
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="text-xs font-bold text-[#0F5C52]">۲. از کدام حساب به کدام حساب؟</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="ledger-label">حساب مبدا (برداشت)</label>
                <select
                  value={sourceAccountId}
                  onChange={(e) => setSourceAccountId(e.target.value)}
                  className="ledger-input"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.bankName || (b.type === 'cash' ? 'صندوق' : 'کارتخوان')})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="ledger-label">حساب مقصد (واریز)</label>
                <select
                  value={destinationAccountId}
                  onChange={(e) => setDestinationAccountId(e.target.value)}
                  className="ledger-input"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id} disabled={b.id === sourceAccountId}>
                      {b.title} {b.id === sourceAccountId ? '(حساب مبدا)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="p-5 space-y-3.5">
            <div className="text-xs font-bold text-[#0F5C52]">۳. تاریخ و جزئیات</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="ledger-label">تاریخ (شمسی)</label>
                <input
                  type="text"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="ledger-input font-mono"
                  required
                />
              </div>
              <div>
                <label className="ledger-label">شناسه پیگیری (اختیاری)</label>
                <input
                  type="text"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder="مثلاً TRF-87421"
                  className="ledger-input font-mono"
                />
              </div>
            </div>

            <div>
              <label className="ledger-label">عنوان و شرح</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="ledger-input mb-2"
                required
              />
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="توضیح تکمیلی بابت شارژ تنخواه یا جابه‌جایی موجودی..."
                className="ledger-input resize-none"
              />
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[#5C5C57] bg-[#F7F7F5] p-3 rounded-xl">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#15803D]" />
              <span>سند دوبل انتقال به‌صورت خودکار صادر و موجودی هر دو حساب به‌روز می‌شود.</span>
            </div>
          </div>

          <div className="px-5 py-3.5 bg-[#FBFBF9] flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-xs font-medium text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] transition"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] transition"
            >
              ثبت انتقال وجه
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
