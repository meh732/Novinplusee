import React, { useRef, useState } from 'react';
import {
  X,
  FileCheck2,
  CreditCard,
  Building2,
  User,
  Hash,
  Calendar,
  FileText,
  Save,
  AlertCircle,
  Camera,
  Upload,
  Trash2,
  Image as ImageIcon,
  CheckCircle2,
} from 'lucide-react';
import { useAccounting } from '../../context/AccountingContext';
import { ChequeRecord } from '../../types/accounting';
import { ShamsiDateInput } from '../common/ShamsiDateInput';
import {
  getCurrentShamsiDate,
  gregorianToJalali,
  formatNumberWithCommas,
  parseNumberFromInput,
  toPersianDigits,
} from '../../utils/dateUtils';
import {
  cleanSayadId,
  compressChequeImageFile,
  formatSayadId,
  getNextChequeBackNumber,
  shamsiToEpochDay,
} from '../../utils/chequeUtils';
import { collectArchivedCheques } from '../../utils/sequenceUtils';

interface ChequeModalProps {
  type: 'receive' | 'payment';
  chequeToEdit?: ChequeRecord;
  onClose: () => void;
  onSaved?: (cheque: ChequeRecord, isEdit: boolean) => void;
}

const IRANIAN_BANKS = [
  'بانک ملت',
  'بانک ملی ایران',
  'بانک صادرات',
  'بانک تجارت',
  'بانک سپه',
  'بانک کشاورزی',
  'بانک مسکن',
  'بانک رفاه کارگران',
  'بانک پاسارگاد',
  'بانک سامان',
  'بانک پارسیان',
  'بانک اقتصاد نوین',
  'بانک شهر',
  'بانک آینده',
  'بانک دی',
  'بانک سینا',
  'بانک گردشگری',
  'بانک خاورمیانه',
  'بانک قرض‌الحسنه مهر ایران',
  'بانک قرض‌الحسنه رسالت',
  'پست بانک ایران',
  'بانک توسعه تعاون',
  'بانک صنعت و معدن',
  'سایر بانک‌ها',
];

function addDaysToShamsi(baseShamsi: string, addDays: number): string {
  const baseDay = shamsiToEpochDay(baseShamsi);
  if (baseDay === null) return baseShamsi;
  const targetMs = (baseDay + addDays) * 86400000;
  const d = new Date(targetMs);
  const [jy, jm, jd] = gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  const mm = jm < 10 ? `0${jm}` : String(jm);
  const dd = jd < 10 ? `0${jd}` : String(jd);
  return `${jy}/${mm}/${dd}`;
}

export const ChequeModal: React.FC<ChequeModalProps> = ({
  type: initialType,
  chequeToEdit,
  onClose,
  onSaved,
}) => {
  const { contacts, bankAccounts, cheques, financialYears, settings, addCheque, updateCheque } =
    useAccounting();
  const isEditing = Boolean(chequeToEdit);
  const backNumberOptions = {
    activeFiscalYear: settings.financialYear,
    continueAcrossYears: Boolean(settings.numbering?.continueChequeBackNumberAcrossYears),
    archivedCheques: collectArchivedCheques(financialYears),
  };

  const [chequeType, setChequeType] = useState<'receive' | 'payment'>(
    chequeToEdit?.type || initialType
  );
  const isReceive = chequeType === 'receive';

  const banksOnly = bankAccounts.filter((b) => b.type === 'bank' && b.isActive);
  const defaultToday = getCurrentShamsiDate();

  const [issueDate, setIssueDate] = useState(chequeToEdit?.issueDate || defaultToday);
  const [dueDate, setDueDate] = useState(
    chequeToEdit?.dueDate || addDaysToShamsi(defaultToday, 30)
  );
  const [amount, setAmount] = useState<string>(
    chequeToEdit?.amount ? String(chequeToEdit.amount) : ''
  );
  const [backNumber, setBackNumber] = useState(
    chequeToEdit?.backNumber || getNextChequeBackNumber(cheques, backNumberOptions)
  );
  const [chequeNumber, setChequeNumber] = useState(chequeToEdit?.chequeNumber || '');
  const [sayadId, setSayadId] = useState(
    cleanSayadId(chequeToEdit?.sayadId || chequeToEdit?.sayadNumber || '')
  );
  const [bankName, setBankName] = useState(
    chequeToEdit?.bankName || (!isReceive && banksOnly[0]?.bankName) || 'بانک ملت'
  );
  const [branchName, setBranchName] = useState(chequeToEdit?.branchName || '');
  const [contactId, setContactId] = useState(chequeToEdit?.contactId || '');
  const [contactName, setContactName] = useState(chequeToEdit?.contactName || '');
  const [bankAccountId, setBankAccountId] = useState(
    chequeToEdit?.bankAccountId || (!isReceive && banksOnly[0]?.id) || ''
  );
  const [drawerName, setDrawerName] = useState(
    chequeToEdit?.drawerName || (!isReceive ? settings.companyName : '')
  );
  const [notes, setNotes] = useState(chequeToEdit?.notes || '');
  const [imageDataUrl, setImageDataUrl] = useState<string>(chequeToEdit?.imageDataUrl || '');
  const [imageFileName, setImageFileName] = useState<string>(chequeToEdit?.imageFileName || '');
  const [imageSizeKb, setImageSizeKb] = useState<number | null>(null);
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const handleContactChange = (cid: string) => {
    setContactId(cid);
    const found = contacts.find((c) => c.id === cid);
    if (found) {
      setContactName(found.name);
      if (isReceive && !drawerName) {
        setDrawerName(found.name);
      }
    }
  };

  const handleBankAccountSelect = (bid: string) => {
    setBankAccountId(bid);
    const b = bankAccounts.find((x) => x.id === bid);
    if (b) {
      if (b.bankName) setBankName(b.bankName);
      if (b.branchName) setBranchName(b.branchName);
    }
  };

  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setIsCompressingImage(true);
    try {
      const result = await compressChequeImageFile(file);
      setImageDataUrl(result.dataUrl);
      setImageFileName(result.fileName);
      setImageSizeKb(result.sizeKb);
    } catch (err: any) {
      setError(err?.message || 'خطا در بارگذاری تصویر چک.');
    } finally {
      setIsCompressingImage(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const numericAmount = parseNumberFromInput(amount);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      setError('لطفاً مبلغ معتبر و بزرگتر از صفر برای چک وارد کنید.');
      return;
    }

    if (!chequeNumber.trim()) {
      setError('لطفاً شماره سریال چک را وارد نمایید.');
      return;
    }

    const cleanedSayad = cleanSayadId(sayadId);
    if (cleanedSayad && cleanedSayad.length !== 16) {
      setError('شناسه صیاد در صورت ورود باید دقیقاً ۱۶ رقم باشد.');
      return;
    }

    if (!contactName.trim()) {
      setError(
        isReceive
          ? 'لطفاً طرف‌حساب (پرداخت‌کننده چک) را مشخص کنید.'
          : 'لطفاً طرف‌حساب (ذینفع / دریافت‌کننده چک) را مشخص کنید.'
      );
      return;
    }

    if (!dueDate.trim()) {
      setError('لطفاً تاریخ سررسید چک را وارد کنید.');
      return;
    }

    const selectedBankAcc = bankAccounts.find((b) => b.id === bankAccountId);

    if (isEditing && chequeToEdit) {
      const updatedPatch: Partial<ChequeRecord> = {
        backNumber: backNumber.trim() || undefined,
        chequeNumber: chequeNumber.trim(),
        sayadId: cleanedSayad || undefined,
        sayadNumber: cleanedSayad || undefined,
        bankName: bankName.trim() || 'نامشخص',
        branchName: branchName.trim() || undefined,
        amount: numericAmount,
        issueDate: issueDate.trim(),
        dueDate: dueDate.trim(),
        contactId: contactId || undefined,
        contactName: contactName.trim(),
        bankAccountId: !isReceive ? bankAccountId || undefined : chequeToEdit.bankAccountId,
        bankAccountTitle: !isReceive
          ? selectedBankAcc?.title || chequeToEdit.bankAccountTitle
          : chequeToEdit.bankAccountTitle,
        drawerName: drawerName.trim() || (isReceive ? contactName.trim() : settings.companyName),
        imageDataUrl: imageDataUrl || undefined,
        imageFileName: imageDataUrl ? imageFileName || 'cheque.jpg' : undefined,
        notes: notes.trim() || undefined,
      };
      updateCheque(chequeToEdit.id, updatedPatch);
      if (onSaved) onSaved({ ...chequeToEdit, ...updatedPatch }, true);
      onClose();
      return;
    }

    const created = addCheque({
      type: chequeType,
      backNumber: backNumber.trim() || getNextChequeBackNumber(cheques, backNumberOptions),
      chequeNumber: chequeNumber.trim(),
      sayadId: cleanedSayad || undefined,
      sayadNumber: cleanedSayad || undefined,
      bankName: bankName.trim() || 'نامشخص',
      branchName: branchName.trim() || undefined,
      amount: numericAmount,
      issueDate: issueDate.trim(),
      dueDate: dueDate.trim(),
      contactId: contactId || undefined,
      contactName: contactName.trim(),
      bankAccountId: !isReceive ? bankAccountId || undefined : undefined,
      bankAccountTitle: !isReceive ? selectedBankAcc?.title : undefined,
      drawerName: drawerName.trim() || (isReceive ? contactName.trim() : settings.companyName),
      status: 'pending',
      imageDataUrl: imageDataUrl || undefined,
      imageFileName: imageDataUrl ? imageFileName || 'cheque.jpg' : undefined,
      sentReminderStages: [],
      notes: notes.trim() || undefined,
    });

    if (onSaved) onSaved(created, false);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl border border-[#E5E5DF] w-full max-w-2xl max-h-[94dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#ECECE6] bg-[#FBFBF9] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                isReceive ? 'bg-[#E9F4F2] text-[#0F5C52]' : 'bg-[#FEF3C7] text-[#B45309]'
              }`}
            >
              {isReceive ? <FileCheck2 className="w-5 h-5" /> : <CreditCard className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-sm sm:text-base text-[#171717] truncate">
                {isEditing
                  ? `ویرایش چک ${isReceive ? 'دریافتی' : 'صادره کارفرما'} · ${chequeToEdit?.chequeNumber}`
                  : isReceive
                  ? 'ثبت چک دریافتی جدید در دفتر چک'
                  : 'صدور چک کارفرما (پرداختی) در دفتر چک'}
              </h2>
              <p className="text-[11px] text-[#5C5C57] truncate">
                {isReceive
                  ? 'ثبت خودکار در اسناد دریافتنی نزد صندوق (۱۰۲۰۱) + یادآور ۳ مرحله‌ای سررسید'
                  : 'ثبت خودکار در چک‌های پرداختنی کارفرما (۳۰۲۰۱) + یادآور ۳ مرحله‌ای سررسید'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#5C5C57] hover:bg-[#EFEFEA] transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form id="cheque-modal-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Type Switcher (only when creating new) */}
          {!isEditing && (
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F4F4F0] rounded-xl border border-[#E5E5DF]">
              <button
                type="button"
                onClick={() => setChequeType('receive')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                  isReceive
                    ? 'bg-white text-[#0F5C52] shadow-xs border border-[#E5E5DF]'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                <span>چک دریافتی از مشتری</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setChequeType('payment');
                  if (!drawerName) setDrawerName(settings.companyName);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                  !isReceive
                    ? 'bg-white text-[#B45309] shadow-xs border border-[#E5E5DF]'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>چک صادره کارفرما (پرداختی)</span>
              </button>
            </div>
          )}

          {/* Row 1: Amount & Due Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5">
                مبلغ چک ({settings.currency}) <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={formatNumberWithCommas(amount, true)}
                onChange={(e) => setAmount(String(parseNumberFromInput(e.target.value) || ''))}
                placeholder="مثلاً 250,000,000"
                className="w-full px-3.5 py-2.5 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-base font-bold text-[#171717] tabular-nums focus:bg-white focus:border-[#0F5C52] focus:outline-none"
                required
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-[#2E2E2B] flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#5C5C57]" />
                  <span>تاریخ سررسید <span className="text-[#DC2626]">*</span></span>
                </label>
                <div className="flex items-center gap-1">
                  {[15, 30, 60, 90].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDueDate(addDaysToShamsi(issueDate || defaultToday, d))}
                      className="px-1.5 py-0.5 text-[10px] font-medium text-[#0F5C52] bg-[#E9F4F2] hover:bg-[#D5EBE7] rounded transition tabular-nums"
                    >
                      +{toPersianDigits(d)} روز
                    </button>
                  ))}
                </div>
              </div>
              <ShamsiDateInput
                value={dueDate}
                onChange={setDueDate}
                placeholder="1405/03/15"
                className="w-full px-3.5 py-2.5 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-sm font-bold font-mono text-[#171717] tabular-nums text-center focus:bg-white focus:border-[#0F5C52] focus:outline-none"
                required
              />
            </div>
          </div>

          {/* Row 2: Back Number (پشت‌نمره), Cheque Number & 16-Digit Sayad ID */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5 flex items-center gap-1">
                <Hash className="w-3.5 h-3.5 text-[#0F5C52]" />
                <span>پشت‌نمره چک</span>
              </label>
              <input
                type="text"
                dir="ltr"
                value={backNumber}
                onChange={(e) => setBackNumber(e.target.value)}
                placeholder="1001"
                className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-sm font-mono font-bold text-[#0F5C52] tabular-nums text-left focus:bg-white focus:border-[#0F5C52] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5 flex items-center gap-1">
                <Hash className="w-3.5 h-3.5 text-[#5C5C57]" />
                <span>شماره سریال چک <span className="text-[#DC2626]">*</span></span>
              </label>
              <input
                type="text"
                dir="ltr"
                value={chequeNumber}
                onChange={(e) => setChequeNumber(e.target.value)}
                placeholder="654321"
                className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-sm font-mono tabular-nums text-left focus:bg-white focus:border-[#0F5C52] focus:outline-none"
                required
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-[#2E2E2B]">
                  شناسه ۱۶ رقمی صیاد
                </label>
                <span
                  className={`text-[10px] font-semibold tabular-nums ${
                    sayadId.length === 16
                      ? 'text-[#0F5C52]'
                      : sayadId.length > 0
                      ? 'text-[#B45309]'
                      : 'text-[#8A8A82]'
                  }`}
                >
                  {toPersianDigits(sayadId.length)} / ۱۶
                </span>
              </div>
              <input
                type="text"
                dir="ltr"
                inputMode="numeric"
                value={sayadId}
                onChange={(e) => setSayadId(cleanSayadId(e.target.value))}
                placeholder="16 digit Sayad"
                maxLength={16}
                className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs font-mono tabular-nums tracking-wider text-left focus:bg-white focus:border-[#0F5C52] focus:outline-none"
              />
              {sayadId.length > 0 && (
                <div className="text-[10px] text-[#5C5C57] font-mono tabular-nums mt-1 text-left" dir="ltr">
                  {formatSayadId(sayadId)}
                </div>
              )}
            </div>
          </div>

          {/* Row 3: Contact & Employer Bank Account (if issued) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-[#5C5C57]" />
                <span>
                  {isReceive ? 'طرف‌حساب (پرداخت‌کننده چک)' : 'طرف‌حساب (در وجه / ذینفع)'}{' '}
                  <span className="text-[#DC2626]">*</span>
                </span>
              </label>
              <select
                value={contactId}
                onChange={(e) => handleContactChange(e.target.value)}
                className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none mb-1.5"
              >
                <option value="">-- انتخاب از لیست طرف‌حساب‌ها --</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.companyName ? `(${c.companyName})` : ''}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="یا نام شخص / شرکت را مستقیماً تایپ کنید..."
                className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none"
                required
              />
            </div>

            {!isReceive ? (
              <div>
                <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5 flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-[#5C5C57]" />
                  <span>حساب بانکی دسته‌چک کارفرما</span>
                </label>
                <select
                  value={bankAccountId}
                  onChange={(e) => handleBankAccountSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none mb-1.5"
                >
                  <option value="">-- انتخاب حساب بانکی شرکت --</option>
                  {banksOnly.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} {b.accountNumber ? `(${b.accountNumber})` : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[#5C5C57]">
                  هنگام پاس شدن چک، مبلغ به صورت خودکار از این حساب بانکی کسر می‌شود.
                </p>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5">
                  نام صادرکننده / صاحب حساب چک
                </label>
                <input
                  type="text"
                  value={drawerName}
                  onChange={(e) => setDrawerName(e.target.value)}
                  placeholder="نام درج‌شده روی برگه چک (در صورت تفاوت با مشتری)"
                  className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none mb-1.5"
                />
                <p className="text-[11px] text-[#5C5C57]">
                  در صورت چک خرج‌شده از مشتری، نام صاحب اصلی چک را ثبت کنید.
                </p>
              </div>
            )}
          </div>

          {/* Row 4: Bank Name, Branch & Issue Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5">
                نام بانک عهده چک <span className="text-[#DC2626]">*</span>
              </label>
              <select
                value={IRANIAN_BANKS.includes(bankName) ? bankName : 'سایر بانک‌ها'}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none"
              >
                {IRANIAN_BANKS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5">
                نام شعبه / کد شعبه
              </label>
              <input
                type="text"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="مثلاً بازار بزرگ کد ۲۱۴"
                className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5">
                تاریخ ثبت / صدور چک
              </label>
              <ShamsiDateInput
                value={issueDate}
                onChange={setIssueDate}
                placeholder="1405/01/15"
                className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm font-mono tabular-nums text-center focus:bg-white focus:border-[#0F5C52] focus:outline-none"
              />
            </div>
          </div>

          {/* Row 5: Cheque Image Attachment (Upload or Mobile Camera) */}
          <div className="p-3.5 rounded-xl border border-[#E5E5DF] bg-[#FBFBF9] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-[#0F5C52]" />
                <div>
                  <div className="text-xs font-semibold text-[#171717]">
                    پیوست تصویر چک (اسکن یا عکس موبایل)
                  </div>
                  <div className="text-[11px] text-[#5C5C57]">
                    تصویر به صورت خودکار فشرده و داخل آرشیو دفتر چک ذخیره می‌شود
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageFileSelected}
                  className="hidden"
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleImageFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isCompressingImage}
                  onClick={() => cameraInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg border border-[#DCDBD4] bg-white hover:bg-[#F4F4F0] text-[#171717] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition"
                >
                  <Camera className="w-3.5 h-3.5 text-[#0F5C52]" />
                  <span>دوربین</span>
                </button>
                <button
                  type="button"
                  disabled={isCompressingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg border border-[#0F5C52] bg-[#E9F4F2] hover:bg-[#D5EBE7] text-[#0F5C52] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{imageDataUrl ? 'تعویض تصویر' : 'انتخاب تصویر چک'}</span>
                </button>
              </div>
            </div>

            {isCompressingImage && (
              <div className="text-xs text-[#0F5C52] py-2">در حال پردازش و بهینه‌سازی تصویر چک...</div>
            )}

            {imageDataUrl && !isCompressingImage && (
              <div className="flex items-center gap-3 p-2 bg-white rounded-xl border border-[#E5E5DF]">
                <img
                  src={imageDataUrl}
                  alt="پیش‌نمایش تصویر چک"
                  className="w-24 h-14 object-cover rounded-lg border border-[#E5E5DF] shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-[#171717] flex items-center gap-1.5 truncate">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                    <span className="truncate">{imageFileName || 'تصویر چک پیوست شد'}</span>
                  </div>
                  <div className="text-[11px] text-[#5C5C57] mt-0.5 tabular-nums">
                    {imageSizeKb ? `حجم بهینه‌شده: ${toPersianDigits(imageSizeKb)} کیلوبایت` : 'آماده ذخیره در پرونده چک'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setImageDataUrl('');
                    setImageFileName('');
                    setImageSizeKb(null);
                  }}
                  className="p-2 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg transition shrink-0"
                  title="حذف تصویر پیوست‌شده"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Row 6: Notes */}
          <div>
            <label className="block text-xs font-semibold text-[#2E2E2B] mb-1.5 flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-[#5C5C57]" />
              <span>توضیحات تکمیلی (بابت فاکتور / توافق / وضعیت ثبت صیاد)</span>
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثلاً در سامانه صیاد ثبت و تایید شد — بابت فاکتور شماره ..."
              className="w-full px-3.5 py-2 bg-[#FBFBF9] border border-[#DCDBD4] rounded-xl text-xs sm:text-sm text-[#171717] focus:bg-white focus:border-[#0F5C52] focus:outline-none"
            />
          </div>
        </form>

        {/* Sticky Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#ECECE6] bg-[#FBFBF9] flex items-center justify-end gap-2 shrink-0 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs sm:text-sm font-medium text-[#5C5C57] bg-white hover:bg-[#F2F2EE] border border-[#DCDBD4] rounded-xl transition whitespace-nowrap"
          >
            انصراف
          </button>
          <button
            type="submit"
            form="cheque-modal-form"
            className={`px-5 py-2 text-xs sm:text-sm font-semibold text-white rounded-xl transition flex items-center gap-2 whitespace-nowrap ${
              isReceive ? 'bg-[#0F5C52] hover:bg-[#0B473F]' : 'bg-[#B45309] hover:bg-[#92400E]'
            }`}
          >
            <Save className="w-4 h-4" />
            <span>
              {isEditing
                ? 'ذخیره تغییرات چک'
                : isReceive
                ? 'ثبت چک دریافتی'
                : 'صدور و ثبت چک کارفرما'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
