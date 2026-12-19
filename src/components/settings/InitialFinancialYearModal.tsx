import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import {
  Calendar,
  Building2,
  Coins,
  ShieldCheck,
  CheckCircle2,
  ArrowLeft
} from 'lucide-react';
import { getCurrentShamsiDate } from '../../utils/dateUtils';

interface InitialFinancialYearModalProps {
  isOpen: boolean;
}

export const InitialFinancialYearModal: React.FC<InitialFinancialYearModalProps> = ({ isOpen }) => {
  const { settings, updateSettings, createNewFinancialYear } = useAccounting();

  // Extract current shamsi year as a smart default placeholder
  const currentShamsiYear = getCurrentShamsiDate().split('/')[0] || '1403';

  const [companyName, setCompanyName] = useState(settings.companyName || 'حسابداری مِه');
  const [year, setYear] = useState(currentShamsiYear);
  const [title, setTitle] = useState(`سال مالی ${currentShamsiYear} (فعال)`);
  const [startDate, setStartDate] = useState(`${currentShamsiYear}/01/01`);
  const [endDate, setEndDate] = useState(`${currentShamsiYear}/12/29`);
  const [currency, setCurrency] = useState<'تومان' | 'ریال'>(settings.currency || 'تومان');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleYearChange = (val: string) => {
    const cleanYear = val.trim();
    setYear(cleanYear);
    if (cleanYear.length >= 2) {
      setTitle(`سال مالی ${cleanYear} (فعال)`);
      setStartDate(`${cleanYear}/01/01`);
      setEndDate(`${cleanYear}/12/29`);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim()) {
      setError('لطفاً نام کسب‌وکار یا شرکت را وارد فرمایید.');
      return;
    }
    if (!year.trim() || year.trim().length < 2) {
      setError('لطفاً سال مالی معتبر (مانند ۱۴۰۳ یا ۱۴۰۴) را وارد فرمایید.');
      return;
    }

    setError('');

    // Create initial financial year
    createNewFinancialYear(year.trim(), title.trim(), startDate.trim(), endDate.trim());

    // Update settings
    updateSettings({
      companyName: companyName.trim(),
      financialYear: year.trim(),
      currency,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#171717]/50 backdrop-blur-[2px] p-0 sm:p-4 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-[#E5E5DF] max-w-lg w-full max-h-[94dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden">
        {/* Compact Fixed Header */}
        <div className="bg-[#FBFBF9] border-b border-[#E5E5DF] px-4 py-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-lg flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#171717] truncate">
                راه‌اندازی اولیه و تعریف سال مالی
              </h2>
              <p className="text-[11px] text-[#5C5C57] truncate">
                مشخصات اولیه را تایید و فعالیت با سامانه را شروع کنید
              </p>
            </div>
          </div>
        </div>

        {/* Scrollable Body + Sticky Footer Form */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-2.5">
            {error && (
              <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-[#B91C1C] font-semibold text-xs">
                {error}
              </div>
            )}

            <div>
              <label className="ledger-label flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-[#0F5C52]" />
                <span>نام شرکت / فروشگاه / واحد تجاری</span>
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="مثال: شرکت بازرگانی مه"
                className="ledger-input font-semibold"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="ledger-label flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#0F5C52]" />
                  <span>سال مالی (۴ رقم)</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={year}
                  onChange={(e) => handleYearChange(e.target.value)}
                  placeholder="1405"
                  className="ledger-input font-mono font-bold text-[#0F5C52] text-center"
                  required
                />
              </div>

              <div>
                <label className="ledger-label flex items-center gap-1">
                  <Coins className="w-3.5 h-3.5 text-[#0F5C52]" />
                  <span>واحد پول اصلی</span>
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as 'تومان' | 'ریال')}
                  className="ledger-input font-semibold"
                >
                  <option value="تومان">تومان (پیش‌نهادی)</option>
                  <option value="ریال">ریال</option>
                </select>
              </div>
            </div>

            <div>
              <label className="ledger-label">عنوان دوره مالی</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="ledger-input"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="ledger-label">تاریخ شروع دوره</label>
                <input
                  type="text"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="ledger-input font-mono text-center"
                />
              </div>
              <div>
                <label className="ledger-label">تاریخ پایان دوره</label>
                <input
                  type="text"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="ledger-input font-mono text-center"
                />
              </div>
            </div>

            <div className="p-2.5 bg-[#ECF5F3] rounded-xl border border-[#C6E2DC] flex items-center gap-2 text-[#0F5C52] text-[11px]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                سرفصل‌های استاندارد حسابداری به‌طور خودکار آماده ثبت و صدور اسناد خواهند بود.
              </span>
            </div>
          </div>

          {/* Sticky Always-Visible Start Action Footer */}
          <div className="shrink-0 px-3.5 py-2.5 sm:px-4 sm:py-3 bg-[#FBFBF9] border-t border-[#E5E5DF] pb-safe">
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-[#0F5C52] hover:bg-[#0B463E] active:scale-[0.99] text-white rounded-xl font-bold text-xs sm:text-sm transition"
            >
              <span>افتتاح و شروع فعالیت با سال مالی {year || '...'}</span>
              <ArrowLeft className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
