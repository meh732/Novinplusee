import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { AccountCategory, AccountLevel, AccountNature } from '../../types/accounting';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  X,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  BookOpen,
} from 'lucide-react';

export const ChartOfAccountsView: React.FC = () => {
  const {
    chartOfAccounts,
    vouchers,
    addAccountCategory,
    updateAccountCategory,
    deleteAccountCategory,
    restoreStandardIranianAccounts,
  } = useAccounting();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLevel, setSelectedLevel] = useState<AccountLevel | 'all'>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingDeleteAcc, setPendingDeleteAcc] = useState<AccountCategory | null>(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [accountToEdit, setAccountToEdit] = useState<AccountCategory | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Form State
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [level, setLevel] = useState<AccountLevel>('moein');
  const [parentCode, setParentCode] = useState('');
  const [nature, setNature] = useState<AccountNature>('debit');
  const [description, setDescription] = useState('');

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const suggestNextChildCode = (parent: AccountCategory): string => {
    const siblings = chartOfAccounts.filter((a) => a.parentCode === parent.code);
    const padLen = parent.level === 'moein' ? 3 : 2;
    let maxSuffix = 0;
    siblings.forEach((s) => {
      if (s.code.startsWith(parent.code)) {
        const suffix = parseInt(s.code.slice(parent.code.length), 10);
        if (!Number.isNaN(suffix) && suffix > maxSuffix) maxSuffix = suffix;
      }
    });
    return `${parent.code}${String(maxSuffix + 1).padStart(padLen, '0')}`;
  };

  const openAddModal = (parent?: AccountCategory) => {
    setAccountToEdit(null);
    setFormError(null);
    if (parent) {
      setParentCode(parent.code);
      setNature(parent.nature);
      if (parent.level === 'group') {
        setLevel('kol');
      } else if (parent.level === 'kol') {
        setLevel('moein');
      } else {
        setLevel('tafsili');
      }
      setCode(suggestNextChildCode(parent));
    } else {
      setParentCode('');
      setCode('');
      setLevel('moein');
      setNature('debit');
    }
    setTitle('');
    setDescription('');
    setIsModalOpen(true);
  };

  const openEditModal = (acc: AccountCategory) => {
    setAccountToEdit(acc);
    setFormError(null);
    setCode(acc.code);
    setTitle(acc.title);
    setLevel(acc.level);
    setParentCode(acc.parentCode || '');
    setNature(acc.nature);
    setDescription(acc.description || '');
    setIsModalOpen(true);
  };

  const confirmDelete = (acc: AccountCategory) => {
    const res = deleteAccountCategory(acc.id);
    setPendingDeleteAcc(null);
    if (!res.success) {
      showFeedback('error', res.message || 'امکان حذف این سرفصل وجود ندارد.');
      return;
    }
    showFeedback('success', `سرفصل «${acc.code} - ${acc.title}» با موفقیت حذف شد.`);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!code.trim() || !title.trim()) {
      setFormError('کد و عنوان سرفصل حسابداری الزامی است.');
      return;
    }

    const res = accountToEdit
      ? updateAccountCategory(accountToEdit.id, {
          code: code.trim(),
          title: title.trim(),
          level,
          parentCode: parentCode.trim() || undefined,
          nature,
          description: description.trim() || undefined,
        })
      : addAccountCategory({
          code: code.trim(),
          title: title.trim(),
          level,
          parentCode: parentCode.trim() || undefined,
          nature,
          description: description.trim() || undefined,
          isSystem: false,
        });

    if (!res.success) {
      setFormError(res.message || 'خطا در ذخیره سرفصل حسابداری.');
      return;
    }

    setIsModalOpen(false);
    showFeedback(
      'success',
      accountToEdit
        ? `سرفصل «${code.trim()} - ${title.trim()}» با موفقیت ویرایش شد.`
        : `سرفصل جدید «${code.trim()} - ${title.trim()}» به کدینگ حسابداری اضافه شد.`
    );
  };

  const handleRestoreIranianStandard = () => {
    const { addedCount } = restoreStandardIranianAccounts();
    if (addedCount > 0) {
      showFeedback(
        'success',
        `${addedCount} سرفصل استاندارد حسابداری ایران (سازمان حسابرسی) بدون تغییر در سرفصل‌های فعلی شما بازیابی و اضافه شد.`
      );
    } else {
      showFeedback('success', 'تمام سرفصل‌های استاندارد حسابداری ایران هم‌اکنون در کدینگ شما موجود هستند.');
    }
  };

  // Precompute voucher usage per account code for clear badges
  const usedCodeSet = new Set<string>();
  vouchers.forEach((v) => v.items.forEach((it) => usedCodeSet.add(it.accountCode)));

  // Filter accounts
  const filteredAccounts = chartOfAccounts.filter((acc) => {
    const q = searchQuery.trim().toLowerCase();
    const matchSearch =
      q === '' ||
      acc.code.toLowerCase().includes(q) ||
      acc.title.toLowerCase().includes(q) ||
      (acc.description && acc.description.toLowerCase().includes(q));

    const matchLevel = selectedLevel === 'all' || acc.level === selectedLevel;

    return matchSearch && matchLevel;
  });

  const getLevelName = (lvl: AccountLevel) => {
    switch (lvl) {
      case 'group':
        return 'گروه';
      case 'kol':
        return 'کل';
      case 'moein':
        return 'معین';
      case 'tafsili':
        return 'تفصیلی';
      default:
        return lvl;
    }
  };

  return (
    <div className="space-y-3 animate-in fade-in duration-150">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-[#171717] tracking-tight flex items-center gap-2">
            <span>کدینگ و سرفصل‌های استاندارد حسابداری ایران</span>
          </h1>
          <p className="text-[11px] text-[#5C5C57] mt-0.5">
            درختواره ۴ سطحی منطبق با استانداردهای سازمان حسابرسی ایران — کاملاً قابل ویرایش، افزودن و حذف
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleRestoreIranianStandard}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#FBFBF9] text-[#5C5C57] border border-[#D4D4CC] rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#0F5C52]" />
            <span>بازگردانی استاندارد ایران</span>
          </button>

          <button
            type="button"
            onClick={() => openAddModal()}
            id="btn-add-account"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>سرفصل جدید</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0F5C52]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Inline Delete Confirmation */}
      {pendingDeleteAcc && (
        <div className="p-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="text-[#92400E] font-medium">
            آیا از حذف سرفصل{' '}
            <strong className="font-mono text-[#171717]">
              {pendingDeleteAcc.code} — {pendingDeleteAcc.title}
            </strong>{' '}
            اطمینان دارید؟ (در صورت وجود زیرحساب یا گردش در اسناد، حذف برای حفظ تراز دفاتر مسدود می‌شود.)
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPendingDeleteAcc(null)}
              className="px-3 py-1.5 bg-white border border-[#E5E5DF] text-[#5C5C57] rounded-lg font-semibold hover:bg-[#F7F7F5]"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={() => confirmDelete(pendingDeleteAcc)}
              className="px-3 py-1.5 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-lg font-semibold"
            >
              تایید حذف
            </button>
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 p-2.5 border-b border-[#EFEFEA]">
          {/* Neutral Segmented Level Tabs */}
          <div className="inline-flex items-center p-0.5 bg-[#EFEFEA] rounded-lg gap-0.5 overflow-x-auto max-w-full text-xs">
            {[
              { id: 'all', label: 'همه سطوح', count: chartOfAccounts.length },
              { id: 'group', label: 'گروه', count: chartOfAccounts.filter((a) => a.level === 'group').length },
              { id: 'kol', label: 'کل', count: chartOfAccounts.filter((a) => a.level === 'kol').length },
              { id: 'moein', label: 'معین', count: chartOfAccounts.filter((a) => a.level === 'moein').length },
              { id: 'tafsili', label: 'تفصیلی', count: chartOfAccounts.filter((a) => a.level === 'tafsili').length },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedLevel(tab.id as AccountLevel | 'all')}
                className={`px-2.5 py-1.5 rounded-md font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                  selectedLevel === tab.id
                    ? 'bg-white text-[#171717] shadow-2xs'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] text-[#8A8A82] tabular-nums">{tab.count}</span>
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی کد یا نام سرفصل..."
              className="w-full pl-3 pr-9 py-1.5 text-xs bg-[#F7F7F5] border border-[#E5E5DF] rounded-lg outline-hidden focus:bg-white focus:border-[#0F5C52] transition"
            />
          </div>
        </div>

        {/* Accounts Table */}
        <PinchZoomReportWrapper contentMinWidth={720}>
          <table className="w-full text-right text-xs">
            <thead className="bg-[#FBFBF9] text-[#5C5C57] font-semibold border-b border-[#EFEFEA]">
              <tr>
                <th className="py-2 px-2.5 font-mono w-24">کد حساب</th>
                <th className="py-2 px-2.5 min-w-[220px]">عنوان سرفصل حسابداری</th>
                <th className="py-2 px-2.5 w-20">سطح</th>
                <th className="py-2 px-2.5 w-20">ماهیت</th>
                <th className="py-2 px-2.5 min-w-[160px] hidden sm:table-cell">توضیحات</th>
                <th className="py-2 px-2.5 text-center w-24">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEA] font-medium">
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#8A8A82]">
                    <BookOpen className="w-6 h-6 mx-auto mb-1.5 opacity-40" />
                    سرفصلی با این جستجو یافت نشد.
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => {
                  const isUsed = usedCodeSet.has(acc.code);
                  const indentClass =
                    acc.level === 'group'
                      ? 'font-bold text-[#171717] bg-[#FBFBF9]'
                      : acc.level === 'kol'
                      ? 'font-semibold text-[#171717] pr-4'
                      : acc.level === 'moein'
                      ? 'text-[#3F3F3C] pr-7'
                      : 'text-[#5C5C57] pr-10';

                  const levelBadgeColor =
                    acc.level === 'group'
                      ? 'bg-[#171717] text-white border-[#171717]'
                      : acc.level === 'kol'
                      ? 'bg-[#ECF5F3] text-[#0F5C52] border-[#C6E2DC]'
                      : acc.level === 'moein'
                      ? 'bg-[#F7F7F5] text-[#5C5C57] border-[#E5E5DF]'
                      : 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]';

                  return (
                    <tr key={acc.id} className="hover:bg-[#FBFBF9] transition">
                      <td className="py-1.5 px-2.5 font-mono font-bold text-[#0F5C52] tabular-nums">
                        {acc.code}
                      </td>
                      <td className={`py-1.5 px-2.5 ${indentClass}`}>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {acc.level === 'group' && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[#171717] shrink-0" />
                          )}
                          {acc.level === 'kol' && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[#0F5C52] shrink-0" />
                          )}
                          {acc.level === 'moein' && (
                            <span className="w-1 h-1 rounded-full bg-[#8A8A82] shrink-0" />
                          )}
                          <span>{acc.title}</span>
                          {isUsed && (
                            <span className="text-[10px] text-[#0F5C52] font-normal">
                              • دارای گردش
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-1.5 px-2.5">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${levelBadgeColor}`}>
                          {getLevelName(acc.level)}
                        </span>
                      </td>
                      <td className="py-1.5 px-2.5">
                        {acc.nature === 'debit' ? (
                          <span className="text-[#171717] text-[11px] font-medium">بدهکار</span>
                        ) : acc.nature === 'credit' ? (
                          <span className="text-[#0F5C52] text-[11px] font-medium">بستانکار</span>
                        ) : (
                          <span className="text-[#5C5C57] text-[11px] font-medium">دوگانه</span>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 text-[#8A8A82] text-[11px] truncate max-w-xs hidden sm:table-cell">
                        {acc.description || '-'}
                      </td>
                      <td className="py-1.5 px-2.5 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {acc.level !== 'tafsili' && (
                            <button
                              type="button"
                              onClick={() => openAddModal(acc)}
                              title="افزودن زیرحساب"
                              className="p-1 text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] rounded transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            title="ویرایش سرفصل"
                            className="p-1 text-[#5C5C57] hover:text-[#B45309] hover:bg-[#FFFBEB] rounded transition"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteAcc(acc)}
                            title="حذف سرفصل"
                            className="p-1 text-[#5C5C57] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </PinchZoomReportWrapper>
      </div>

      {/* Account Add/Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-md max-h-[94dvh] sm:max-h-[90dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#EFEFEA] bg-[#FBFBF9] px-4 py-3 shrink-0">
              <h3 className="font-bold text-[#171717] text-sm">
                {accountToEdit ? `ویرایش سرفصل ${accountToEdit.code}` : 'تعریف سرفصل جدید حسابداری'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-[#8A8A82] hover:text-[#171717] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-2.5">
                {formError && (
                  <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="ledger-label">سطح حساب</label>
                    <select
                      value={level}
                      onChange={(e) => setLevel(e.target.value as AccountLevel)}
                      className="ledger-input py-1.5"
                    >
                      <option value="group">گروه (۱ رقمی)</option>
                      <option value="kol">کل (۲ تا ۳ رقمی)</option>
                      <option value="moein">معین (۴ تا ۶ رقمی)</option>
                      <option value="tafsili">تفصیلی</option>
                    </select>
                  </div>
                  <div>
                    <label className="ledger-label">کد حسابداری *</label>
                    <input
                      type="text"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="مثال: 10106"
                      dir="ltr"
                      className="ledger-input py-1.5 font-mono font-bold text-left"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="ledger-label">عنوان سرفصل حساب *</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="مثال: موجودی پارچه نخ‌پنبه یا بانک صادرات..."
                    className="ledger-input py-1.5"
                    required
                  />
                </div>

                <div>
                  <label className="ledger-label">ماهیت حساب</label>
                  <select
                    value={nature}
                    onChange={(e) => setNature(e.target.value as AccountNature)}
                    className="ledger-input py-1.5"
                  >
                    <option value="debit">بدهکار (دارایی / بهای تمام‌شده / هزینه)</option>
                    <option value="credit">بستانکار (بدهی / حقوق مالکانه / درآمد)</option>
                    <option value="both">دوگانه / تعدیلی</option>
                  </select>
                </div>

                <div>
                  <label className="ledger-label">کد سرفصل بالادست (والد)</label>
                  <input
                    type="text"
                    value={parentCode}
                    onChange={(e) => setParentCode(e.target.value)}
                    placeholder="مثال: 101"
                    dir="ltr"
                    className="ledger-input py-1.5 font-mono text-left"
                  />
                </div>

                <div>
                  <label className="ledger-label">توضیحات و یادداشت</label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="شرح استاندارد کاربرد این سرفصل..."
                    className="ledger-input py-1.5"
                  />
                </div>
              </div>

              <div className="shrink-0 flex justify-end gap-2 px-4 py-2.5 bg-[#FBFBF9] border-t border-[#E5E5DF] pb-safe">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3.5 py-2 text-[#5C5C57] hover:bg-[#F2F2EE] rounded-xl font-medium transition"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold transition"
                >
                  ذخیره سرفصل
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
