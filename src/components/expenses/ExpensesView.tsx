import React, { useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { Expense } from '../../types/accounting';
import { formatCurrency } from '../../utils/dateUtils';
import { ExpenseModal } from './ExpenseModal';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
} from 'lucide-react';

export const ExpensesView: React.FC = () => {
  const { expenses, deleteExpense, chartOfAccounts, settings } = useAccounting();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [expenseToEdit, setExpenseToEdit] = useState<Expense | null>(null);

  const expenseAccounts = chartOfAccounts.filter((a) => a.code.startsWith('7') && a.level === 'moein');

  const filteredExpenses = expenses.filter((exp) => {
    const matchCat = selectedCategoryFilter === 'all' || exp.accountCode === selectedCategoryFilter;
    const desc = exp.description || exp.title || '';
    const matchSearch =
      searchQuery === '' ||
      desc.includes(searchQuery) ||
      exp.accountTitle.includes(searchQuery) ||
      (exp.beneficiary && exp.beneficiary.includes(searchQuery)) ||
      (exp.trackingNumber && exp.trackingNumber.includes(searchQuery));

    return matchCat && matchSearch;
  });

  const totalExpenseSum = expenses.reduce((sum, e) => sum + e.amount, 0);

  const handleDelete = (exp: Expense) => {
    deleteExpense(exp.id);
  };

  return (
    <div className="space-y-3 animate-in fade-in duration-150">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-[#171717] tracking-tight">
            هزینه‌های جاری
          </h1>
          <p className="text-[11px] text-[#5C5C57]">
            ثبت هزینه‌های اداری، اجاره، حقوق و حمل‌ونقل با صدور خودکار سند
          </p>
        </div>

        <button
          onClick={() => {
            setExpenseToEdit(null);
            setIsModalOpen(true);
          }}
          id="btn-add-expense"
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold transition whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>ثبت هزینه جدید</span>
        </button>
      </div>

      {/* Cohesive 3-Column Horizontal Strip */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#EFEFEA]">
        <div className="px-3 py-2.5">
          <div className="text-[11px] font-medium text-[#5C5C57]">جمع کل هزینه‌ها</div>
          <div className="text-sm sm:text-base font-bold text-[#B91C1C] font-mono tabular-nums mt-0.5">
            {formatCurrency(totalExpenseSum, settings.currency)}
          </div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] font-medium text-[#5C5C57]">تعداد ردیف‌های ثبت‌شده</div>
          <div className="text-sm sm:text-base font-bold text-[#171717] font-mono tabular-nums mt-0.5">
            {expenses.length} مورد
          </div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] font-medium text-[#5C5C57]">سرفصل‌های فعال</div>
          <div className="text-sm sm:text-base font-bold text-[#171717] font-mono tabular-nums mt-0.5">
            {expenseAccounts.length} سرفصل
          </div>
        </div>
      </div>

      {/* Table & Filter */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 border-b border-[#EFEFEA]">
          {/* Neutral Segmented Category Tabs */}
          <div className="inline-flex items-center p-1 bg-[#EFEFEA] rounded-xl gap-0.5 overflow-x-auto max-w-full text-xs">
            <button
              onClick={() => setSelectedCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                selectedCategoryFilter === 'all'
                  ? 'bg-white text-[#171717] shadow-xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <span>همه سرفصل‌ها</span>
              <span className="font-mono text-[11px] text-[#8A8A82] tabular-nums">
                {expenses.length}
              </span>
            </button>

            {expenseAccounts.slice(0, 5).map((acc) => (
              <button
                key={acc.id}
                onClick={() => setSelectedCategoryFilter(acc.code)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                  selectedCategoryFilter === acc.code
                    ? 'bg-white text-[#171717] shadow-xs'
                    : 'text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                <span>{acc.title}</span>
                <span className="font-mono text-[11px] text-[#8A8A82] tabular-nums">
                  {expenses.filter((e) => e.accountCode === acc.code).length}
                </span>
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی شرح یا دریافت‌کننده..."
              className="w-full pl-3 pr-9 py-2 text-xs bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl outline-hidden focus:bg-white focus:border-[#0F5C52] transition"
            />
          </div>
        </div>

        {/* Expenses Table */}
        <PinchZoomReportWrapper contentMinWidth={720}>
          <table className="w-full text-right text-xs">
            <thead className="bg-[#FBFBF9] text-[#5C5C57] font-semibold border-b border-[#EFEFEA]">
              <tr>
                <th className="py-3 px-4 w-24 font-mono">تاریخ</th>
                <th className="py-3 px-4 min-w-[200px]">شرح هزینه</th>
                <th className="py-3 px-4 w-36">سرفصل</th>
                <th className="py-3 px-4 w-36">منبع پرداخت</th>
                <th className="py-3 px-4 w-28">دریافت‌کننده</th>
                <th className="py-3 px-4 text-left w-32">مبلغ ({settings.currency})</th>
                <th className="py-3 px-4 text-center w-20">سند</th>
                <th className="py-3 px-4 text-center w-24">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEA]">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#8A8A82]">
                    هیچ هزینه‌ای با مشخصات انتخابی یافت نشد.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-[#FBFBF9] transition">
                    <td className="py-3 px-4 font-mono text-[#5C5C57] tabular-nums">{exp.date}</td>
                    <td className="py-3 px-4 font-semibold text-[#171717]">{exp.description}</td>
                    <td className="py-3 px-4 text-[#5C5C57]">{exp.accountTitle}</td>
                    <td className="py-3 px-4 text-[#171717]">
                      {exp.sourceAccountTitle || (exp.paymentType === 'cash' ? 'صندوق' : 'بانک')}
                      {exp.trackingNumber && (
                        <span className="block text-[10px] text-[#8A8A82] font-mono tabular-nums mt-0.5">
                          پیگیری: {exp.trackingNumber}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#5C5C57]">{exp.beneficiary || '—'}</td>
                    <td className="py-3 px-4 font-mono font-bold text-[#B91C1C] text-left tabular-nums">
                      {formatCurrency(exp.amount, settings.currency)}
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-[11px] text-[#5C5C57] tabular-nums">
                      {exp.voucherId ? `#${exp.voucherId.replace('vch-', '')}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => {
                            setExpenseToEdit(exp);
                            setIsModalOpen(true);
                          }}
                          title="ویرایش هزینه"
                          className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] rounded-lg transition"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(exp)}
                          title="حذف هزینه"
                          className="p-1.5 text-[#5C5C57] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </PinchZoomReportWrapper>
      </div>

      {/* Expense Modal */}
      {isModalOpen && (
        <ExpenseModal
          expenseToEdit={expenseToEdit}
          onClose={() => {
            setIsModalOpen(false);
            setExpenseToEdit(null);
          }}
        />
      )}
    </div>
  );
};
