import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { BankAccount, BankAccountType } from '../../types/accounting';
import { calculateBankCardex } from '../../utils/financialCalculations';
import {
  formatCurrency,
  getCurrentShamsiDate,
  parseNumberFromInput,
  formatNumberWithCommas,
  numberToWordsPersian,
} from '../../utils/dateUtils';
import { BankCardexModal } from './BankCardexModal';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import {
  Landmark,
  Plus,
  Search,
  CreditCard,
  FileText,
  Edit2,
  Trash2,
  X,
  Wallet,
  Scale,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

export const BankAndCashView: React.FC = () => {
  const {
    bankAccounts,
    addBankAccount,
    updateBankAccount,
    deleteBankAccount,
    addExpense,
    addVoucher,
    invoices,
    expenses,
    vouchers,
    financialTransactions,
    cheques,
    settings,
  } = useAccounting();

  const [activeTypeTab, setActiveTypeTab] = useState<BankAccountType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAccountForCardex, setSelectedAccountForCardex] = useState<BankAccount | null>(null);

  // Bank Reconciliation (مغایرت‌گیری بانکی) Modal State
  const [reconcileAccount, setReconcileAccount] = useState<BankAccount | null>(null);
  const [bankStatementBalance, setBankStatementBalance] = useState<number>(0);
  const [reconcileNote, setReconcileNote] = useState<string>('کارمزد خدمات بانکی و رفع مغایرت صورتحساب');
  const [reconcileSuccessMsg, setReconcileSuccessMsg] = useState<string | null>(null);

  // Modal State for Add / Edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [accountToEdit, setAccountToEdit] = useState<BankAccount | null>(null);

  // Form Fields
  const [title, setTitle] = useState('');
  const [type, setType] = useState<BankAccountType>('bank');
  const [bankName, setBankName] = useState('بانک ملت');
  const [accountNumber, setAccountNumber] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [shebaNumber, setShebaNumber] = useState('');
  const [branchName, setBranchName] = useState('');
  const [initialBalance, setInitialBalance] = useState<number>(0);

  const openReconcileModal = (acc: BankAccount) => {
    const cardex = calculateBankCardex(acc, invoices, expenses, vouchers, financialTransactions, cheques);
    setReconcileAccount(acc);
    setBankStatementBalance(cardex.currentBalance);
    setReconcileNote('کارمزد خدمات بانکی / تعدیل مغایرت صورتحساب بانک');
  };

  const handleRecordBankReconciliationAdjustment = (diffAmount: number) => {
    if (!reconcileAccount || diffAmount === 0) return;
    const absDiff = Math.abs(diffAmount);

    if (diffAmount < 0) {
      // Bank statement is lower than book balance -> record bank fee / expense (70401)
      addExpense({
        date: getCurrentShamsiDate(),
        accountCode: '70401',
        accountTitle: 'کارمزد خدمات بانکی و دستگاه پوز',
        title: reconcileNote || 'کارمزد بانکی طبق مغایرت‌گیری',
        amount: absDiff,
        paymentType: reconcileAccount.type === 'cash' ? 'cash' : 'bank',
        sourceAccountId: reconcileAccount.id,
        sourceAccountTitle: reconcileAccount.title,
        beneficiary: reconcileAccount.bankName || 'بانک',
        trackingNumber: `REC-${Date.now().toString().slice(-5)}`,
        description: `${reconcileNote} (رفع مغایرت صورتحساب ${reconcileAccount.title})`,
      });
    } else {
      // Bank statement is higher than book balance -> record bank interest / revenue (50301)
      addVoucher({
        date: getCurrentShamsiDate(),
        referenceNumber: `REC-${Date.now().toString().slice(-5)}`,
        description: `ثبت سود سپرده / واریزی انتقالی بابت رفع مغایرت بانکی (${reconcileAccount.title})`,
        type: 'manual',
        items: [
          {
            id: `vi-rec-deb-${Date.now()}`,
            accountCode: reconcileAccount.type === 'cash' ? '10101' : '10102',
            accountTitle: reconcileAccount.type === 'cash' ? 'صندوق‌ها' : 'حساب‌های بانکی ریالی',
            tafsiliId: reconcileAccount.id,
            tafsiliTitle: reconcileAccount.title,
            description: `${reconcileNote} - افزایش موجودی طبق صورتحساب بانک`,
            debit: absDiff,
            credit: 0,
          },
          {
            id: `vi-rec-crd-${Date.now()}`,
            accountCode: '50301',
            accountTitle: 'سود سپرده‌های بانکی',
            tafsiliTitle: reconcileAccount.title,
            description: `سود سپرده / تعدیل مثبت مغایرت بانکی`,
            debit: 0,
            credit: absDiff,
          },
        ],
      });
    }

    setReconcileSuccessMsg(
      `سند رفع مغایرت بانکی به مبلغ ${formatCurrency(absDiff, settings.currency)} برای «${reconcileAccount.title}» با موفقیت ثبت شد و موجودی دفاتر با صورتحساب بانک تراز گردید.`
    );
    setReconcileAccount(null);
    setTimeout(() => setReconcileSuccessMsg(null), 7000);
  };

  const openAddModal = (defaultType: BankAccountType = 'bank') => {
    setAccountToEdit(null);
    setTitle('');
    setType(defaultType);
    setBankName(defaultType === 'cash' ? 'صندوق' : 'بانک ملت');
    setAccountNumber('');
    setCardNumber('');
    setShebaNumber('');
    setBranchName('');
    setInitialBalance(0);
    setIsModalOpen(true);
  };

  const openEditModal = (acc: BankAccount) => {
    setAccountToEdit(acc);
    setTitle(acc.title);
    setType(acc.type);
    setBankName(acc.bankName || '');
    setAccountNumber(acc.accountNumber || '');
    setCardNumber(acc.cardNumber || '');
    setShebaNumber(acc.shebaNumber || '');
    setBranchName(acc.branchName || '');
    setInitialBalance(acc.initialBalance);
    setIsModalOpen(true);
  };

  const handleDelete = (acc: BankAccount) => {
    deleteBankAccount(acc.id);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    if (accountToEdit) {
      updateBankAccount(accountToEdit.id, {
        title: title.trim(),
        type,
        bankName,
        accountNumber,
        cardNumber,
        shebaNumber,
        branchName,
        initialBalance,
      });
    } else {
      addBankAccount({
        title: title.trim(),
        type,
        bankName,
        accountNumber,
        cardNumber,
        shebaNumber,
        branchName,
        initialBalance,
        isActive: true,
      });
    }

    setIsModalOpen(false);
  };

  // Filter accounts
  const filteredAccounts = bankAccounts.filter((acc) => {
    const matchType = activeTypeTab === 'all' || acc.type === activeTypeTab;
    const matchSearch =
      searchQuery === '' ||
      acc.title.includes(searchQuery) ||
      (acc.bankName && acc.bankName.includes(searchQuery)) ||
      (acc.accountNumber && acc.accountNumber.includes(searchQuery)) ||
      (acc.cardNumber && acc.cardNumber.includes(searchQuery));

    return matchType && matchSearch;
  });

  // Calculate Total Liquid Assets
  const totalLiquidity = bankAccounts.reduce((sum, b) => {
    const { currentBalance } = calculateBankCardex(
      b,
      invoices,
      expenses,
      vouchers,
      financialTransactions,
      cheques
    );
    return sum + currentBalance;
  }, 0);

  return (
    <div className="space-y-3 animate-in fade-in duration-150">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-[#171717] tracking-tight">
            نقد، بانک و صندوق‌ها
          </h1>
          <p className="text-[11px] text-[#5C5C57]">
            مشاهده موجودی لحظه‌ای حساب‌ها، کاردکس گردش و مغایرت‌گیری با صورتحساب بانکی
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => openAddModal('bank')}
            id="btn-add-bank"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>حساب بانکی جدید</span>
          </button>
          <button
            onClick={() => openAddModal('cash')}
            id="btn-add-cash"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#FBFBF9] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#5C5C57]" />
            <span>صندوق جدید</span>
          </button>
          {bankAccounts.length > 0 && (
            <button
              onClick={() => openReconcileModal(bankAccounts[0])}
              id="btn-bank-reconciliation"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#FBFBF9] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold transition whitespace-nowrap"
            >
              <Scale className="w-3.5 h-3.5 text-[#5C5C57]" />
              <span>مغایرت‌گیری</span>
            </button>
          )}
        </div>
      </div>

      {reconcileSuccessMsg && (
        <div className="p-3.5 bg-[#ECF5F3] border border-[#C6E2DC] rounded-xl flex items-center justify-between text-xs text-[#0F5C52] font-semibold">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#0F5C52] shrink-0" />
            <span>{reconcileSuccessMsg}</span>
          </div>
          <button onClick={() => setReconcileSuccessMsg(null)} className="text-[#0F5C52] hover:opacity-75">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cohesive Horizontal Ledger Strip */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#EFEFEA]">
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#5C5C57]">کل نقدینگی آماده</div>
          <div className="text-base sm:text-lg font-bold text-[#0F5C52] font-mono tabular-nums mt-1">
            {formatCurrency(totalLiquidity, settings.currency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#5C5C57]">حساب‌های بانکی</div>
          <div className="text-base sm:text-lg font-bold text-[#171717] font-mono tabular-nums mt-1">
            {bankAccounts.filter((b) => b.type === 'bank').length} حساب
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-medium text-[#5C5C57]">صندوق‌ها و کارتخوان‌ها</div>
          <div className="text-base sm:text-lg font-bold text-[#171717] font-mono tabular-nums mt-1">
            {bankAccounts.filter((b) => b.type === 'cash' || b.type === 'pos').length} پایانه
          </div>
        </div>
      </div>

      {/* Table & Filtering */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 border-b border-[#EFEFEA]">
          {/* Neutral Segmented Tabs */}
          <div className="inline-flex items-center p-1 bg-[#EFEFEA] rounded-xl gap-0.5 overflow-x-auto max-w-full text-xs">
            {[
              { id: 'all', label: 'همه حساب‌ها', count: bankAccounts.length },
              { id: 'bank', label: 'حساب بانکی', count: bankAccounts.filter((b) => b.type === 'bank').length },
              { id: 'cash', label: 'صندوق', count: bankAccounts.filter((b) => b.type === 'cash').length },
              { id: 'pos', label: 'کارتخوان (POS)', count: bankAccounts.filter((b) => b.type === 'pos').length },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTypeTab(tab.id as BankAccountType | 'all')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeTypeTab === tab.id
                    ? 'bg-white text-[#171717] shadow-xs'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] text-[#8A8A82] tabular-nums">
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی نام بانک، حساب یا شبا..."
              className="w-full pl-2.5 pr-8 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md outline-hidden focus:bg-white focus:border-emerald-500"
            />
          </div>
        </div>

        {/* Accounts Table */}
        <PinchZoomReportWrapper contentMinWidth={760}>
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-100/70 text-slate-700 font-bold border-b border-slate-200">
              <tr>
                <th className="py-2 px-2.5 min-w-[200px]">عنوان حساب / صندوق</th>
                <th className="py-2 px-2.5 w-24">نوع</th>
                <th className="py-2 px-2.5 w-28 font-mono">شماره حساب</th>
                <th className="py-2 px-2.5 w-32 font-mono">شماره کارت / شبا</th>
                <th className="py-2 px-2.5 text-left w-32">مانده اول دوره</th>
                <th className="py-2 px-2.5 text-left w-36">موجودی لحظه‌ای ({settings.currency})</th>
                <th className="py-2 px-2.5 text-center w-28">کاردکس و عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {filteredAccounts.map((acc) => {
                const { currentBalance } = calculateBankCardex(
                  acc,
                  invoices,
                  expenses,
                  vouchers,
                  financialTransactions,
                  cheques
                );

                const typeBadge =
                  acc.type === 'bank'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : acc.type === 'cash'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-indigo-50 text-indigo-700 border-indigo-200';

                const typeLabel =
                  acc.type === 'bank' ? 'بانک' : acc.type === 'cash' ? 'صندوق' : 'کارتخوان';

                return (
                  <tr key={acc.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-2 px-2.5">
                      <div className="font-bold text-slate-900">{acc.title}</div>
                      {acc.bankName && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {acc.bankName} {acc.branchName ? `(شعبه ${acc.branchName})` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2.5">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${typeBadge}`}>
                        {typeLabel}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 font-mono text-slate-700">{acc.accountNumber || '-'}</td>
                    <td className="py-2 px-2.5 font-mono text-slate-500 text-[11px]">
                      {acc.cardNumber || acc.shebaNumber || '-'}
                    </td>
                    <td className="py-2 px-2.5 font-mono text-slate-600 text-left">
                      {formatCurrency(acc.initialBalance, settings.currency)}
                    </td>
                    <td className="py-2 px-2.5 font-mono font-bold text-left text-xs text-emerald-700">
                      {formatCurrency(currentBalance, settings.currency)}
                    </td>
                    <td className="py-2 px-2.5 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => setSelectedAccountForCardex(acc)}
                          title="مشاهده کاردکس نقد و بانک"
                          className="flex items-center gap-1 px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded text-xs font-semibold transition"
                        >
                          <FileText className="w-3 h-3" />
                          <span>کاردکس</span>
                        </button>
                        <button
                          onClick={() => openReconcileModal(acc)}
                          title="مغایرت‌گیری صورتحساب بانک"
                          className="flex items-center gap-1 px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded text-xs font-semibold transition"
                        >
                          <Scale className="w-3 h-3" />
                          <span>مغایرت</span>
                        </button>
                        <button
                          onClick={() => openEditModal(acc)}
                          title="ویرایش حساب"
                          className="p-1 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(acc)}
                          title="حذف حساب"
                          className="p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </PinchZoomReportWrapper>
      </div>

      {/* Add / Edit Bank Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-lg max-h-[94dvh] sm:max-h-[90dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#EFEFEA] bg-[#FBFBF9] px-4 py-3 shrink-0">
              <h3 className="font-bold text-[#171717] text-sm truncate">
                {accountToEdit ? `ویرایش ${accountToEdit.title}` : 'تعریف حساب، صندوق یا کارتخوان جدید'}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 text-[#8A8A82] hover:text-[#171717] rounded-lg shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">نوع نقد و بانک</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as BankAccountType)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-md p-1.5 font-medium"
                  >
                    <option value="bank">حساب بانکی جاری / پس‌انداز</option>
                    <option value="cash">صندوق نقدی (تنخواه‌گردان)</option>
                    <option value="pos">دستگاه کارتخوان متصل (POS)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">عنوان حساب / صندوق</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="مثال: بانک ملت شعبه ونک..."
                    className="w-full bg-slate-50 border border-slate-300 rounded-md p-1.5 font-medium"
                    required
                  />
                </div>
              </div>

              {type !== 'cash' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">نام بانک</label>
                      <input
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="بانک ملت، ملی، سامان..."
                        className="w-full bg-slate-50 border border-slate-300 rounded-md p-1.5"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">کد یا نام شعبه</label>
                      <input
                        type="text"
                        value={branchName}
                        onChange={(e) => setBranchName(e.target.value)}
                        placeholder="شعبه بازار..."
                        className="w-full bg-slate-50 border border-slate-300 rounded-md p-1.5"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">شماره حساب</label>
                      <input
                        type="text"
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                        placeholder="123456789"
                        className="w-full bg-slate-50 border border-slate-300 rounded-md p-1.5 font-mono text-left"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">شماره کارت ۱۶ رقمی</label>
                      <input
                        type="text"
                        value={cardNumber}
                        onChange={(e) => setCardNumber(e.target.value)}
                        placeholder="61043378..."
                        className="w-full bg-slate-50 border border-slate-300 rounded-md p-1.5 font-mono text-left"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">شماره شبا (IBAN)</label>
                    <input
                      type="text"
                      value={shebaNumber}
                      onChange={(e) => setShebaNumber(e.target.value)}
                      placeholder="IR..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-md p-1.5 font-mono text-left"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  موجودی اولیه اول دوره ({settings.currency})
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={formatNumberWithCommas(initialBalance)}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setInitialBalance(parseNumberFromInput(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-md p-1.5 font-mono font-bold text-left"
                />
                {initialBalance > 0 && (
                  <div className="text-[10px] text-emerald-700 mt-1 font-medium">
                    معادل: {numberToWordsPersian(initialBalance)} {settings.currency}
                  </div>
                )}
              </div>

              </div>

              <div className="shrink-0 flex justify-end gap-2 px-4 py-2.5 bg-[#FBFBF9] border-t border-[#E5E5DF] pb-safe">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-[#5C5C57] hover:bg-[#F2F2EE] rounded-xl font-medium"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold"
                >
                  ذخیره حساب
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bank Reconciliation (مغایرت‌گیری بانکی) Modal */}
      {reconcileAccount && (() => {
        const bookCardex = calculateBankCardex(
          reconcileAccount,
          invoices,
          expenses,
          vouchers,
          financialTransactions,
          cheques
        );
        const bookBalance = bookCardex.currentBalance;
        const diffAmount = bankStatementBalance - bookBalance;
        const pendingReceiveCheques = cheques.filter((c) => c.type === 'receive' && c.status === 'pending');
        const pendingPaymentCheques = cheques.filter((c) => c.type === 'payment' && c.status === 'pending');

        return (
          <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-hidden">
            <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-2xl max-h-[94dvh] sm:max-h-[90dvh] flex flex-col border border-[#E5E5DF] text-xs overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#E5E5DF] bg-[#FBFBF9] px-4 py-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center shrink-0">
                    <Scale className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-[#171717] text-sm truncate">
                      مغایرت‌گیری بانکی و تطبیق صورتحساب
                    </h3>
                    <span className="text-[11px] text-[#5C5C57] truncate block">
                      مقایسه مانده دفاتر با صورتحساب بانک و ثبت خودکار سند رفع مغایرت
                    </span>
                  </div>
                </div>
                <button type="button" onClick={() => setReconcileAccount(null)} className="p-1 text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition shrink-0">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-3.5">

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="ledger-label">انتخاب حساب بانکی / صندوق</label>
                  <select
                    value={reconcileAccount.id}
                    onChange={(e) => {
                      const found = bankAccounts.find((b) => b.id === e.target.value);
                      if (found) openReconcileModal(found);
                    }}
                    className="ledger-input font-semibold"
                  >
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title} ({b.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="ledger-label">
                    مانده اعلامی در صورتحساب بانک ({settings.currency})
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={formatNumberWithCommas(bankStatementBalance)}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setBankStatementBalance(parseNumberFromInput(e.target.value))}
                    className="ledger-input font-mono font-bold text-left text-[#0F5C52]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 bg-[#FBFBF9] rounded-xl border border-[#E5E5DF] divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#E5E5DF]">
                <div className="p-3.5">
                  <div className="text-[#5C5C57] text-[11px]">مانده طبق دفاتر شرکت</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#171717] mt-1">
                    {formatCurrency(bookBalance, settings.currency)}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[#5C5C57] text-[11px]">مانده صورتحساب بانک</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#0F5C52] mt-1">
                    {formatCurrency(bankStatementBalance, settings.currency)}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[#5C5C57] text-[11px]">مبلغ مغایرت (بانک منهای دفاتر)</div>
                  <div
                    className={`text-sm font-bold font-mono tabular-nums mt-1 ${
                      diffAmount === 0 ? 'text-[#15803D]' : 'text-[#B45309]'
                    }`}
                  >
                    {diffAmount === 0
                      ? '۰ (کاملاً منطبق و تراز)'
                      : `${diffAmount > 0 ? '+' : ''}${formatCurrency(diffAmount, settings.currency)}`}
                  </div>
                </div>
              </div>

              {/* Pending Cheques Summary */}
              {(pendingReceiveCheques.length > 0 || pendingPaymentCheques.length > 0) && (
                <div className="bg-[#FBFBF9] p-3 rounded-xl border border-[#E5E5DF] space-y-1.5">
                  <div className="font-semibold text-[#171717] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#B45309]" />
                    <span>اقلام باز و چک‌های در جریان (جهت کنترل اقلام باز بانکی):</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-[#5C5C57]">
                    <div>
                      چک‌های دریافتی وصول‌نشده:{' '}
                      <strong className="font-mono tabular-nums text-[#15803D]">
                        {pendingReceiveCheques.length} فقره ({formatCurrency(pendingReceiveCheques.reduce((s, c) => s + c.amount, 0), settings.currency)})
                      </strong>
                    </div>
                    <div>
                      چک‌های پرداختی پاس‌نشده:{' '}
                      <strong className="font-mono tabular-nums text-[#B91C1C]">
                        {pendingPaymentCheques.length} فقره ({formatCurrency(pendingPaymentCheques.reduce((s, c) => s + c.amount, 0), settings.currency)})
                      </strong>
                    </div>
                  </div>
                </div>
              )}

              {diffAmount !== 0 && (
                <div className="p-3.5 bg-[#FEFCE8]/70 border border-[#FDE68A] rounded-xl space-y-2.5">
                  <div className="font-semibold text-[#92400E]">
                    ثبت خودکار سند رفع مغایرت ({diffAmount < 0 ? 'ثبت کارمزد / کسر از حساب بانکی' : 'ثبت سود سپرده / واریزی ثبت‌نشده'})
                  </div>
                  <div>
                    <label className="ledger-label">شرح سند تعدیل مغایرت بانکی</label>
                    <input
                      type="text"
                      value={reconcileNote}
                      onChange={(e) => setReconcileNote(e.target.value)}
                      className="ledger-input"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleRecordBankReconciliationAdjustment(diffAmount)}
                      className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold transition"
                    >
                      ثبت خودکار سند رفع مغایرت و تراز کردن موجودی بانک
                    </button>
                  </div>
                </div>
              )}

              </div>

              <div className="shrink-0 flex justify-end gap-2 px-4 py-2.5 bg-[#FBFBF9] border-t border-[#E5E5DF] pb-safe">
                <button
                  type="button"
                  onClick={() => {
                    const target = reconcileAccount;
                    setReconcileAccount(null);
                    setSelectedAccountForCardex(target);
                  }}
                  className="px-3.5 py-2 bg-[#F2F2EE] hover:bg-[#E5E5DF] text-[#171717] rounded-xl font-medium transition"
                >
                  مشاهده کاردکس
                </button>
                <button
                  type="button"
                  onClick={() => setReconcileAccount(null)}
                  className="px-4 py-2 bg-white hover:bg-[#F7F7F5] text-[#5C5C57] border border-[#D4D4CC] rounded-xl font-medium transition"
                >
                  بستن
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Cardex Modal */}
      {selectedAccountForCardex && (
        <BankCardexModal
          account={selectedAccountForCardex}
          onClose={() => setSelectedAccountForCardex(null)}
        />
      )}
    </div>
  );
};
