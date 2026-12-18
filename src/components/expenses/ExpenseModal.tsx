import React, { useState } from 'react';
import { Expense } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import {
  getCurrentShamsiDate,
  formatNumberWithCommas,
  parseNumberFromInput,
  numberToWordsPersian,
} from '../../utils/dateUtils';
import { X, AlertCircle, ArrowLeftRight } from 'lucide-react';

interface ExpenseModalProps {
  expenseToEdit?: Expense | null;
  onClose: () => void;
}

export const ExpenseModal: React.FC<ExpenseModalProps> = ({ expenseToEdit, onClose }) => {
  const { chartOfAccounts, bankAccounts, addExpense, updateExpense, settings } = useAccounting();

  // Group 7 Expense Moein accounts (سرفصل‌های هزینه)
  const expenseAccounts = chartOfAccounts.filter((a) => a.code.startsWith('7') && a.level === 'moein');
  const activeBankAccounts = bankAccounts.filter((b) => b.isActive !== false);

  const [date, setDate] = useState<string>(expenseToEdit?.date || getCurrentShamsiDate());
  const [accountCode, setAccountCode] = useState<string>(
    expenseToEdit?.accountCode || expenseAccounts[0]?.code || '70201'
  );
  const [title, setTitle] = useState<string>(expenseToEdit?.title || expenseToEdit?.description || '');
  const [amount, setAmount] = useState<number>(expenseToEdit?.amount || 0);
  const [bankAccountId, setBankAccountId] = useState<string>(
    expenseToEdit?.sourceAccountId || activeBankAccounts[0]?.id || bankAccounts[0]?.id || ''
  );
  const [trackingCode, setTrackingCode] = useState<string>(expenseToEdit?.trackingNumber || '');
  const [description, setDescription] = useState<string>(expenseToEdit?.description || '');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const selectedExpenseAcc = expenseAccounts.find((a) => a.code === accountCode);
  const selectedBankAcc = bankAccounts.find((b) => b.id === bankAccountId);
  const derivedPaymentType: 'cash' | 'bank' = selectedBankAcc?.type === 'cash' ? 'cash' : 'bank';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || amount <= 0) {
      setErrorMsg('لطفاً شرح هزینه و مبلغ معتبر بزرگ‌تر از صفر را وارد کنید.');
      return;
    }
    if (!bankAccountId) {
      setErrorMsg('لطفاً بانک یا صندوق پرداخت‌کننده را انتخاب کنید.');
      return;
    }

    const finalDescription =
      description.trim() && description.trim() !== title.trim()
        ? `${title.trim()} — ${description.trim()}`
        : title.trim();

    const payload = {
      date,
      accountCode,
      accountTitle: selectedExpenseAcc?.title || 'هزینه عمومی',
      title: title.trim(),
      amount,
      paymentType: derivedPaymentType,
      sourceAccountId: bankAccountId,
      sourceAccountTitle:
        selectedBankAcc?.title || (derivedPaymentType === 'cash' ? 'صندوق نقدی' : 'حساب بانکی'),
      trackingNumber: trackingCode.trim(),
      beneficiary: '',
      description: finalDescription,
    };

    if (expenseToEdit) {
      updateExpense(expenseToEdit.id, payload);
    } else {
      addExpense(payload);
    }

    onClose();
  };

  return (
    <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-lg max-h-[94dvh] sm:max-h-[90dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
        {/* Clean Fixed Header */}
        <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-[#171717] text-sm truncate">
              {expenseToEdit ? 'ویرایش سند هزینه' : 'ثبت هزینه جدید'}
            </h3>
            <p className="text-[11px] text-[#5C5C57] truncate">
              بدهکار: سرفصل هزینه · بستانکار: بانک یا صندوق انتخابی (صدور خودکار سند دوبل)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#8A8A82] hover:text-[#171717] hover:bg-[#F2F2EE] rounded-lg transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
            {errorMsg && (
              <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Amount & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="ledger-label">مبلغ هزینه ({settings.currency}) *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={formatNumberWithCommas(amount, true)}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setAmount(parseNumberFromInput(e.target.value))}
                  placeholder="0"
                  className="ledger-input text-lg font-mono font-bold text-[#B91C1C] text-left tabular-nums"
                  required
                />
                {amount > 0 && (
                  <p className="ledger-hint text-[#0F5C52] font-medium">
                    {numberToWordsPersian(amount)} {settings.currency}
                  </p>
                )}
              </div>
              <div>
                <label className="ledger-label">تاریخ هزینه</label>
                <input
                  type="text"
                  dir="ltr"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="ledger-input font-mono text-center tabular-nums"
                  required
                />
              </div>
            </div>

            {/* Two-Sided Accounting Entry: Expense Account (Debit) <-> Bank/Cash (Credit) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#EFEFEA]">
              <div>
                <label className="ledger-label">طرف بدهکار — سرفصل هزینه *</label>
                <select
                  value={accountCode}
                  onChange={(e) => setAccountCode(e.target.value)}
                  className="ledger-input"
                  required
                >
                  {expenseAccounts.map((a) => (
                    <option key={a.id} value={a.code}>
                      {a.code} — {a.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="ledger-label">طرف بستانکار — بانک یا صندوق *</label>
                <select
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="ledger-input"
                  required
                >
                  {(activeBankAccounts.length > 0 ? activeBankAccounts : bankAccounts).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.type === 'cash' ? 'صندوق' : 'بانک'})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Live Double-Entry Preview Strip */}
            <div className="p-2.5 bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 text-[#171717]">
                <span className="font-bold text-[#B91C1C]">بدهکار:</span>
                <span className="truncate">
                  {selectedExpenseAcc ? `${selectedExpenseAcc.code} ${selectedExpenseAcc.title}` : accountCode}
                </span>
              </div>
              <ArrowLeftRight className="w-3.5 h-3.5 text-[#8A8A82] hidden sm:block shrink-0" />
              <div className="flex items-center gap-1.5 text-[#171717]">
                <span className="font-bold text-[#0F5C52]">بستانکار:</span>
                <span className="truncate">{selectedBankAcc?.title || 'انتخاب بانک/صندوق'}</span>
              </div>
            </div>

            {/* Title, Tracking & Optional Note */}
            <div className="space-y-3 pt-2 border-t border-[#EFEFEA]">
              <div>
                <label className="ledger-label">شرح / بابت هزینه *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثلاً: اجاره انبار، کرایه حمل بار، قبض برق، هزینه بسته‌بندی..."
                  className="ledger-input"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="ledger-label">شماره پیگیری / فیش (اختیاری)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value)}
                    placeholder="کد ارجاع بانکی..."
                    className="ledger-input font-mono text-left tabular-nums"
                  />
                </div>
                <div>
                  <label className="ledger-label">توضیحات تکمیلی سند (اختیاری)</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="یادداشت کوتاه..."
                    className="ledger-input"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="shrink-0 flex items-center justify-end gap-2 px-4 py-2.5 bg-[#FBFBF9] border-t border-[#EFEFEA] pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] rounded-xl font-medium transition"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold transition"
            >
              {expenseToEdit ? 'ذخیره تغییرات' : 'ثبت سند هزینه'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
