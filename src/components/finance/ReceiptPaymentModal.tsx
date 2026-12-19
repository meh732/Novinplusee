import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import {
  getCurrentShamsiDate,
  formatNumberWithCommas,
  parseNumberFromInput,
  numberToWordsPersian,
} from '../../utils/dateUtils';
import { X, AlertCircle, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { ShamsiDateInput } from '../common/ShamsiDateInput';

interface ReceiptPaymentModalProps {
  type: 'receipt' | 'payment';
  onClose: () => void;
  defaultContactId?: string;
  onSubmittedForApproval?: (requestNumber: number) => void;
}

export const ReceiptPaymentModal: React.FC<ReceiptPaymentModalProps> = ({
  type,
  onClose,
  defaultContactId,
  onSubmittedForApproval,
}) => {
  const {
    contacts,
    bankAccounts,
    addFinancialTransaction,
    submitPaymentForApproval,
    settings,
  } = useAccounting();

  const isReceipt = type === 'receipt';

  const [date, setDate] = useState<string>(getCurrentShamsiDate());
  const [contactId, setContactId] = useState<string>(defaultContactId || contacts[0]?.id || '');
  const [amountInput, setAmountInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'bank' | 'cash' | 'pos'>('bank');
  const [accountId, setAccountId] = useState<string>(bankAccounts[0]?.id || '');
  const [trackingNumber, setTrackingNumber] = useState<string>('');
  const [title, setTitle] = useState<string>(
    isReceipt ? 'دریافت وجه از طرف‌حساب' : 'پرداخت وجه به طرف‌حساب'
  );
  const [requestedBy, setRequestedBy] = useState<string>('حسابدار سیستم');
  const [description, setDescription] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const numericAmount = parseNumberFromInput(amountInput);

  const filteredAccounts = bankAccounts.filter((b) => {
    if (paymentMethod === 'cash') return b.type === 'cash';
    if (paymentMethod === 'pos') return b.type === 'pos' || b.type === 'bank';
    return b.type === 'bank';
  });

  const displayAccounts = filteredAccounts.length > 0 ? filteredAccounts : bankAccounts;
  const selectedContact = contacts.find((c) => c.id === contactId);
  const selectedAccount =
    displayAccounts.find((b) => b.id === accountId) || displayAccounts[0] || bankAccounts[0];

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const num = parseNumberFromInput(raw);
    setAmountInput(num > 0 ? formatNumberWithCommas(num) : raw);
    if (errorMsg) setErrorMsg(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (numericAmount <= 0) {
      setErrorMsg('لطفاً مبلغ معتبر بزرگتر از صفر وارد کنید.');
      return;
    }

    const contactName = selectedContact ? selectedContact.name : 'طرف‌حساب عمومی';
    const accTitle = selectedAccount ? selectedAccount.title : 'حساب مالی';

    if (isReceipt) {
      addFinancialTransaction({
        type: 'receipt',
        date,
        amount: numericAmount,
        title: title.trim() || 'دریافت وجه',
        description: description.trim() || `دریافت وجه از ${contactName} به ${accTitle}`,
        contactId,
        contactName,
        destinationAccountId: selectedAccount?.id,
        destinationAccountTitle: accTitle,
        paymentMethod,
        trackingNumber: trackingNumber.trim(),
      });
    } else {
      const req = submitPaymentForApproval({
        date,
        amount: numericAmount,
        title: title.trim() || 'پرداخت وجه',
        description: description.trim() || `پرداخت وجه به ${contactName} از ${accTitle}`,
        contactId,
        contactName,
        sourceAccountId: selectedAccount?.id,
        sourceAccountTitle: accTitle,
        paymentMethod,
        trackingNumber: trackingNumber.trim(),
        requestedBy: requestedBy.trim() || 'حسابدار سیستم',
      });
      if (onSubmittedForApproval) {
        onSubmittedForApproval(req.requestNumber);
      }
    }

    onClose();
  };

  return (
    <div className="fixed inset-0 bg-neutral-950/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-xl max-h-[92dvh] flex flex-col border border-[#E5E5DF] overflow-hidden pb-safe">
        {/* Clean Editorial Header */}
        <div className="px-5 py-4 border-b border-[#EFEFEA] flex items-start justify-between gap-4 shrink-0">
          <div>
            <h3 className="font-bold text-base text-[#171717]">
              {isReceipt ? 'ثبت دریافت وجه' : 'ثبت درخواست پرداخت وجه'}
            </h3>
            <p className="text-xs text-[#5C5C57] mt-0.5">
              {isReceipt
                ? 'مبلغ به حساب انتخابی اضافه و سند حسابداری آن به‌صورت خودکار ثبت می‌شود.'
                : 'این درخواست ابتدا به کارتابل مدیریت ارسال می‌شود و پس از تایید نهایی ثبت خواهد شد.'}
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

        {/* Guided Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto flex-1 divide-y divide-[#EFEFEA]">
          {errorMsg && (
            <div className="px-5 py-3 bg-[#FEF2F2] text-[#B91C1C] flex items-center gap-2 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Step 1: Hero Amount & Date */}
          <div className="p-5 space-y-4">
            <div className="text-xs font-bold text-[#0F5C52]">۱. مبلغ و تاریخ</div>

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
                  placeholder="مثلاً ۵,۰۰۰,۰۰۰"
                  dir="ltr"
                  autoFocus
                  className="ledger-input !py-3 !text-xl !font-bold font-mono text-left tracking-tight"
                  required
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-[#8A8A82] pointer-events-none">
                  {settings.currency}
                </span>
              </div>
              {numericAmount > 0 ? (
                <p className="text-xs text-[#0F5C52] font-medium mt-1.5">
                  معادل حروف: {numberToWordsPersian(numericAmount)} {settings.currency}
                </p>
              ) : (
                <p className="ledger-hint">عدد را به {settings.currency} وارد کنید؛ جداکننده هزارگان خودکار اعمال می‌شود.</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="ledger-label">تاریخ (شمسی)</label>
                <ShamsiDateInput
                  value={date}
                  onChange={setDate}
                  placeholder="1405/01/15"
                  className="ledger-input font-mono text-center tabular-nums"
                  required
                />
              </div>

              <div>
                <label className="ledger-label">عنوان کوتاه</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثلاً تسویه فاکتور یا پیش‌پرداخت"
                  className="ledger-input"
                  required
                />
              </div>
            </div>
          </div>

          {/* Step 2: Counterparty & Bank/Cash Account */}
          <div className="p-5 space-y-4">
            <div className="text-xs font-bold text-[#0F5C52]">
              ۲. {isReceipt ? 'پرداخت‌کننده و حساب مقصد' : 'گیرنده وجه و حساب پیشنهادی'}
            </div>

            <div>
              <label className="ledger-label">
                {isReceipt ? 'وجه را از چه کسی دریافت کردید؟' : 'وجه به چه کسی پرداخت می‌شود؟'}
              </label>
              <select
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                className="ledger-input"
              >
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.type === 'customer' ? 'مشتری' : c.type === 'supplier' ? 'تامین‌کننده' : 'طرف‌حساب'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="ledger-label">روش جابه‌جایی وجه</label>
              <div className="grid grid-cols-3 gap-1 bg-[#F2F2EE] p-1 rounded-xl">
                {[
                  { id: 'bank', label: 'بانک / حواله' },
                  { id: 'pos', label: 'کارتخوان POS' },
                  { id: 'cash', label: 'صندوق نقدی' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMethod(m.id as 'bank' | 'cash' | 'pos')}
                    className={`py-2 rounded-lg text-xs font-medium transition ${
                      paymentMethod === m.id
                        ? 'bg-white text-[#171717] font-semibold shadow-xs'
                        : 'text-[#5C5C57] hover:text-[#171717]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="ledger-label">
                  {isReceipt ? 'واریز به کدام حساب؟' : 'برداشت از کدام حساب؟ (قابل تغییر توسط مدیر)'}
                </label>
                <select
                  value={selectedAccount?.id || ''}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="ledger-input"
                >
                  {displayAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.bankName || (b.type === 'cash' ? 'صندوق' : 'کارتخوان')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="ledger-label">شماره پیگیری یا فیش (اختیاری)</label>
                <input
                  type="text"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder="مثلاً 98214560"
                  className="ledger-input font-mono"
                />
              </div>
            </div>
          </div>

          {/* Step 3: Notes & Requester */}
          <div className="p-5 space-y-4">
            <div className="text-xs font-bold text-[#0F5C52]">۳. توضیحات تکمیلی</div>

            {!isReceipt && (
              <div>
                <label className="ledger-label">نام ثبت‌کننده / حسابدار</label>
                <input
                  type="text"
                  value={requestedBy}
                  onChange={(e) => setRequestedBy(e.target.value)}
                  placeholder="نام حسابدار یا کاربر ثبت‌کننده"
                  className="ledger-input"
                />
              </div>
            )}

            <div>
              <label className="ledger-label">بابت / شرح سند</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="توضیح کوتاهی درباره علت دریافت یا پرداخت بنویسید..."
                className="ledger-input resize-none"
              />
            </div>

            <div className="flex items-start gap-2.5 text-[11px] text-[#5C5C57] bg-[#F7F7F5] p-3.5 rounded-xl leading-relaxed">
              {isReceipt ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                  <span>پس از ثبت، سند دوبل و موجودی حساب بانکی بلافاصله به‌روزرسانی می‌شود.</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <span>
                    درخواست به <strong>کارتابل تایید مدیریت</strong> ارسال و نوتیفیکیشن روی گوشی و کامپیوتر مدیر نمایش داده می‌شود؛ تا زمان تایید نهایی، مبلغی از حساب کسر نمی‌شود.
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Sticky Footer */}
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
              {isReceipt ? 'ثبت نهایی دریافت وجه' : 'ارسال به کارتابل تایید مدیریت'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
