import React, { useState, useEffect } from 'react';
import { JournalVoucher, VoucherItem, VoucherStatus } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import {
  getCurrentShamsiDate,
  formatCurrency,
  formatNumberWithCommas,
  parseNumberFromInput,
  numberToWordsPersian,
} from '../../utils/dateUtils';
import { X, Plus, Trash2, FileSpreadsheet, CheckCircle2, AlertCircle } from 'lucide-react';
import { getNextSequenceNumber } from '../../utils/sequenceUtils';
import { SearchableAccountSelect } from '../common/SearchableAccountSelect';
import { ShamsiDateInput } from '../common/ShamsiDateInput';

interface VoucherModalProps {
  voucherToEdit?: JournalVoucher | null;
  onClose: () => void;
}

export const VoucherModal: React.FC<VoucherModalProps> = ({ voucherToEdit, onClose }) => {
  const { chartOfAccounts, bankAccounts, vouchers, addVoucher, updateVoucher, settings } = useAccounting();

  const [voucherNumber, setVoucherNumber] = useState<number>(() => {
    if (voucherToEdit) return voucherToEdit.voucherNumber;
    return getNextSequenceNumber(vouchers, {
      getNumber: (v) => v.voucherNumber,
      getDate: (v) => v.date,
      activeFiscalYear: settings.financialYear,
      continueAcrossYears: false,
    });
  });
  const [date, setDate] = useState<string>(voucherToEdit?.date || getCurrentShamsiDate());
  const [description, setDescription] = useState<string>(voucherToEdit?.description || '');
  const [status, setStatus] = useState<VoucherStatus>(voucherToEdit?.status || 'permanent');

  // Line items
  const [items, setItems] = useState<VoucherItem[]>(() => {
    if (voucherToEdit && voucherToEdit.items.length > 0) {
      return voucherToEdit.items;
    }
    return [
      {
        id: `vi-${Date.now()}-1`,
        accountCode: '10101',
        accountTitle: 'صندوق‌ها',
        tafsiliTitle: '',
        description: '',
        debit: 0,
        credit: 0,
      },
      {
        id: `vi-${Date.now()}-2`,
        accountCode: '50101',
        accountTitle: 'فروش کالای بازرگانی',
        tafsiliTitle: '',
        description: '',
        debit: 0,
        credit: 0,
      },
    ];
  });

  // Helpers for keyboard navigation
  const focusElement = (id: string) => {
    setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.focus();
        if (el instanceof HTMLInputElement) {
          el.select();
        }
      }
    }, 40);
  };

  // Auto focus first input on mount
  useEffect(() => {
    focusElement(voucherToEdit ? 'voucher-row-0-account' : 'voucher-header-number');
  }, []);

  const handleInputFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    e.target.select();
  };

  const addItemRow = () => {
    const currentTotalDebit = items.reduce((sum, item) => sum + (item.debit || 0), 0);
    const currentTotalCredit = items.reduce((sum, item) => sum + (item.credit || 0), 0);
    const remainingDiff = Math.abs(currentTotalDebit - currentTotalCredit);
    const suggestedDebit = currentTotalCredit > currentTotalDebit ? remainingDiff : 0;
    const suggestedCredit = currentTotalDebit > currentTotalCredit ? remainingDiff : 0;

    const newIdx = items.length;
    setItems((prev) => [
      ...prev,
      {
        id: `vi-${Date.now()}-${prev.length + 1}`,
        accountCode: '',
        accountTitle: '',
        tafsiliTitle: '',
        description: prev[prev.length - 1]?.description || description || '',
        debit: suggestedDebit,
        credit: suggestedCredit,
      },
    ]);

    focusElement(`voucher-row-${newIdx}-account`);
  };

  const handleRowCompletion = (idx: number) => {
    if (idx === items.length - 1) {
      // It is the last row: automatically add a new row and focus its account input!
      const currentTotalDebit = items.reduce((sum, item) => sum + (item.debit || 0), 0);
      const currentTotalCredit = items.reduce((sum, item) => sum + (item.credit || 0), 0);
      const remainingDiff = Math.abs(currentTotalDebit - currentTotalCredit);
      const suggestedDebit = currentTotalCredit > currentTotalDebit ? remainingDiff : 0;
      const suggestedCredit = currentTotalDebit > currentTotalCredit ? remainingDiff : 0;

      const nextIdx = items.length;
      setItems((prev) => [
        ...prev,
        {
          id: `vi-${Date.now()}-${prev.length + 1}`,
          accountCode: '',
          accountTitle: '',
          tafsiliTitle: '',
          description: prev[idx]?.description || description || '',
          debit: suggestedDebit,
          credit: suggestedCredit,
        },
      ]);

      focusElement(`voucher-row-${nextIdx}-account`);
    } else {
      // Move to next row's account selector
      focusElement(`voucher-row-${idx + 1}-account`);
    }
  };

  const removeItemRow = (index: number) => {
    if (items.length <= 2) {
      alert('حداقل ۲ سطر برای ثبت سند حسابداری دوبل الزامی است.');
      return;
    }
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const updateItemField = (index: number, field: keyof VoucherItem, val: any) => {
    setItems((prev) => {
      const next = [...prev];
      const row = { ...next[index], [field]: val };

      if (field === 'accountCode') {
        const acc = chartOfAccounts.find((a) => a.code === val);
        if (acc) {
          row.accountTitle = acc.title;
        }
      }

      next[index] = row;
      return next;
    });
  };

  const handleAccountSelect = (index: number, code: string, title: string, suggestedTafsili?: string) => {
    setItems((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        accountCode: code,
        accountTitle: title,
        ...(suggestedTafsili ? { tafsiliTitle: suggestedTafsili } : {}),
      };
      return next;
    });
  };

  const totalDebit = items.reduce((sum, item) => sum + (item.debit || 0), 0);
  const totalCredit = items.reduce((sum, item) => sum + (item.credit || 0), 0);
  const difference = Math.abs(totalDebit - totalCredit);
  const isBalanced = difference === 0 && totalDebit > 0;

  // Auto-balance voucher by filling or creating a matching row
  const handleAutoBalanceVoucher = () => {
    if (difference === 0) return;

    const fillDebit = totalCredit > totalDebit ? difference : 0;
    const fillCredit = totalDebit > totalCredit ? difference : 0;

    const lastIdx = items.length - 1;
    if (items[lastIdx] && items[lastIdx].debit === 0 && items[lastIdx].credit === 0) {
      setItems((prev) =>
        prev.map((item, idx) => {
          if (idx === lastIdx) {
            return {
              ...item,
              debit: fillDebit,
              credit: fillCredit,
            };
          }
          return item;
        })
      );
      setTimeout(() => {
        focusElement(`voucher-row-${lastIdx}-account`);
      }, 50);
    } else {
      setItems((prev) => [
        ...prev,
        {
          id: `vi-${Date.now()}-${prev.length + 1}`,
          accountCode: '',
          accountTitle: '',
          tafsiliTitle: '',
          description: prev[lastIdx]?.description || description || 'تراز سند حسابداری',
          debit: fillDebit,
          credit: fillCredit,
        },
      ]);
      setTimeout(() => {
        focusElement(`voucher-row-${items.length}-account`);
      }, 50);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const cleanedItems = items.filter((i) => (i.debit > 0 || i.credit > 0) && i.accountTitle);

    if (cleanedItems.length < 2) {
      alert('حداقل ۲ آرتیکل معتبر دارای سرفصل حساب و مبلغ برای سند دوبل الزامی است.');
      return;
    }

    if (!isBalanced) {
      alert(
        `خطای عدم تراز سند: جمع بدهکار (${formatCurrency(totalDebit, settings.currency)}) و بستانکار (${formatCurrency(totalCredit, settings.currency)}) با یکدیگر برابر نیستند و دارای اختلاف ${formatCurrency(difference, settings.currency)} می‌باشد.\n\nطبق اصول حسابداری دوبل، ثبت سند نامتراز مجاز نیست. لطفاً از دکمه «تراز خودکار سند» برای رفع اختلاف استفاده فرمایید.`
      );
      return;
    }

    if (voucherToEdit) {
      updateVoucher(voucherToEdit.id, {
        voucherNumber,
        date,
        description: description || 'سند حسابداری دستی',
        items: cleanedItems,
        status: status,
      });
    } else {
      addVoucher({
        voucherNumber,
        date,
        gregorianDate: new Date().toISOString().split('T')[0],
        description: description || 'سند حسابداری دستی',
        items: cleanedItems,
        status: status,
        isAutoGenerated: false,
        sourceType: 'manual',
      });
    }

    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-5xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#EFEFEA] flex items-center justify-between bg-[#FBFBF9]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-[#171717] text-sm">
                {voucherToEdit ? `ویرایش سند حسابداری شماره ${voucherToEdit.voucherNumber}` : 'ثبت سند دوبل حسابداری دستی'}
              </h3>
              <span className="text-[11px] text-[#5C5C57]">
                جستجوی آنی سرفصل‌های حسابداری و کنترل تراز دوبل
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-[#EFEFEA] text-[#8A8A82] hover:text-[#171717] rounded-xl transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              handleSubmit(e as any);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
              return;
            }
            // Prevent accidental standard form submit on Enter
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') {
              e.preventDefault();
            }
          }}
          className="flex-1 overflow-y-auto p-5 space-y-4"
        >
          {/* Header row: Number, Date, Status, Description */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-[#FBFBF9] p-3.5 rounded-xl border border-[#EFEFEA]">
            <div>
              <label className="ledger-label">شماره سند</label>
              <input
                type="number"
                id="voucher-header-number"
                value={voucherNumber}
                onFocus={handleInputFocus}
                onChange={(e) => setVoucherNumber(parseInt(e.target.value) || 0)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (!e.shiftKey) focusElement('voucher-header-date');
                  }
                }}
                className="ledger-input py-1.5 text-xs font-mono font-bold text-left"
                required
              />
            </div>
            <div>
              <label className="ledger-label">تاریخ سند (شمسی)</label>
              <ShamsiDateInput
                id="voucher-header-date"
                value={date}
                onChange={setDate}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    focusElement(e.shiftKey ? 'voucher-header-number' : 'voucher-header-status');
                  }
                }}
                placeholder="1405/01/01"
                className="ledger-input py-1.5 text-xs font-mono text-center tabular-nums"
                required
              />
            </div>
            <div>
              <label className="ledger-label">وضعیت سند</label>
              <select
                id="voucher-header-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as VoucherStatus)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    focusElement(e.shiftKey ? 'voucher-header-date' : 'voucher-header-desc');
                  }
                }}
                className="ledger-input py-1.5 text-xs"
              >
                <option value="permanent">ثبت نهایی و قطعی</option>
                <option value="draft">پیش‌نویس (موقت)</option>
              </select>
            </div>
            <div>
              <label className="ledger-label">شرح کلی سند</label>
              <input
                type="text"
                id="voucher-header-desc"
                value={description}
                onFocus={handleInputFocus}
                onChange={(e) => setDescription(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    focusElement(e.shiftKey ? 'voucher-header-status' : 'voucher-row-0-account');
                  }
                }}
                placeholder="شرح کلی علت صدور سند..."
                className="ledger-input py-1.5 text-xs"
                required
              />
            </div>
          </div>

          {/* Articles Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h4 className="font-bold text-[#171717] text-xs">سطور آرتیکل‌های سند دوبل</h4>
                <span className="text-[11px] text-[#8A8A82]">
                  (با زدن Enter در انتهای سطر، ردیف جدید باز می‌شود)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={addItemRow}
                  id="btn-add-voucher-item"
                  data-kb-add-row="true"
                  className="flex items-center gap-1 px-3 py-1.5 bg-[#ECF5F3] hover:bg-[#DDF0EB] text-[#0F5C52] border border-[#C6E2DC] rounded-lg text-xs font-semibold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>افزودن سطر جدید</span>
                </button>
              </div>
            </div>

            <div className="border border-[#E5E5DF] rounded-xl overflow-visible">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#FBFBF9] text-[#5C5C57] font-semibold border-b border-[#EFEFEA]">
                  <tr>
                    <th className="py-2.5 px-2 w-8 text-center">#</th>
                    <th className="py-2.5 px-3 min-w-[240px]">سرفصل معین / کل</th>
                    <th className="py-2.5 px-3 min-w-[140px]">شخص / تفصیلی</th>
                    <th className="py-2.5 px-3 min-w-[180px]">شرح آرتیکل</th>
                    <th className="py-2.5 px-3 w-36 text-left">بدهکار ({settings.currency})</th>
                    <th className="py-2.5 px-3 w-36 text-left">بستانکار ({settings.currency})</th>
                    <th className="py-2.5 px-2 w-8 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {items.map((row, idx) => (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-2 px-2 text-center text-slate-400 font-mono">{idx + 1}</td>
                      <td className="py-2 px-3">
                        <SearchableAccountSelect
                          id={`voucher-row-${idx}-account`}
                          accounts={chartOfAccounts}
                          bankAccounts={bankAccounts}
                          selectedCode={row.accountCode}
                          onChange={(code, acc, suggestedTafsili) =>
                            handleAccountSelect(idx, code, acc?.title || '', suggestedTafsili)
                          }
                          onEnterNext={() => focusElement(`voucher-row-${idx}-tafsili`)}
                          onShiftEnterPrev={() =>
                            focusElement(
                              idx === 0 ? 'voucher-header-desc' : `voucher-row-${idx - 1}-credit`
                            )
                          }
                          placeholder="اول اسم را تایپ کنید (مثلاً بانک، ملت، صندوق)..."
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          id={`voucher-row-${idx}-tafsili`}
                          placeholder="نام شخص یا مرکز هزینه..."
                          value={row.tafsiliTitle || ''}
                          onFocus={handleInputFocus}
                          onChange={(e) => updateItemField(idx, 'tafsiliTitle', e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusElement(
                                e.shiftKey ? `voucher-row-${idx}-account` : `voucher-row-${idx}-desc`
                              );
                            }
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:bg-white outline-hidden focus:border-emerald-500"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          id={`voucher-row-${idx}-desc`}
                          placeholder="شرح ردیف سند..."
                          value={row.description}
                          onFocus={handleInputFocus}
                          onChange={(e) => updateItemField(idx, 'description', e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusElement(
                                e.shiftKey ? `voucher-row-${idx}-tafsili` : `voucher-row-${idx}-debit`
                              );
                            }
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:bg-white outline-hidden focus:border-emerald-500"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          id={`voucher-row-${idx}-debit`}
                          value={formatNumberWithCommas(row.debit, true)}
                          placeholder="0"
                          onFocus={handleInputFocus}
                          onChange={(e) => {
                            const val = parseNumberFromInput(e.target.value);
                            updateItemField(idx, 'debit', val);
                            if (val > 0) updateItemField(idx, 'credit', 0);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (e.shiftKey) {
                                focusElement(`voucher-row-${idx}-desc`);
                              } else if (row.debit > 0) {
                                // Debit filled, row finished -> create or move to next row
                                handleRowCompletion(idx);
                              } else {
                                // Debit is 0 or empty, move to credit field
                                focusElement(`voucher-row-${idx}-credit`);
                              }
                            }
                          }}
                          className="w-full font-mono font-bold text-left bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:bg-white outline-hidden text-indigo-700 focus:border-indigo-500"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          id={`voucher-row-${idx}-credit`}
                          value={formatNumberWithCommas(row.credit, true)}
                          placeholder="0"
                          onFocus={handleInputFocus}
                          onChange={(e) => {
                            const val = parseNumberFromInput(e.target.value);
                            updateItemField(idx, 'credit', val);
                            if (val > 0) updateItemField(idx, 'debit', 0);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (e.shiftKey) {
                                focusElement(`voucher-row-${idx}-debit`);
                              } else {
                                // Credit entered -> row finished -> create or move to next row
                                handleRowCompletion(idx);
                              }
                            }
                          }}
                          className="w-full font-mono font-bold text-left bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:bg-white outline-hidden text-emerald-700 focus:border-emerald-500"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeItemRow(idx)}
                          className="text-slate-400 hover:text-rose-600 transition"
                          title="حذف آرتیکل"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[#FBFBF9] font-bold border-t border-[#E5E5DF]">
                  <tr>
                    <td colSpan={4} className="py-2.5 px-3 text-right text-[#5C5C57]">
                      جمع کل مبالغ آرتیکل‌های سند:
                    </td>
                    <td className="py-2.5 px-3 text-left font-mono text-sm text-[#171717] tabular-nums">
                      {formatCurrency(totalDebit, settings.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-left font-mono text-sm text-[#0F5C52] tabular-nums">
                      {formatCurrency(totalCredit, settings.currency)}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Balance Indicator & Persian Words */}
          <div
            className={`p-3.5 rounded-xl border flex flex-col md:flex-row items-center justify-between gap-3 text-xs transition-colors ${
              isBalanced
                ? 'bg-[#ECF5F3] border-[#C6E2DC]'
                : 'bg-[#FEF2F2] border-[#FECACA]'
            }`}
          >
            <div className="flex flex-wrap items-center gap-3">
              {isBalanced ? (
                <div className="flex items-center gap-2 text-[#0F5C52] font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>تراز سند کاملاً صحیح است (جمع بدهکار و بستانکار برابر)</span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-[#B91C1C] font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    سند نامتراز است — اختلاف:{' '}
                    <strong className="font-mono text-sm tabular-nums">
                      {formatCurrency(difference, settings.currency)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={handleAutoBalanceVoucher}
                    className="mr-2 px-3 py-1 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-lg font-semibold text-xs transition flex items-center gap-1"
                  >
                    <span>تراز خودکار سند</span>
                    <span className="font-mono text-[11px] opacity-90">({formatCurrency(difference, settings.currency)})</span>
                  </button>
                </div>
              )}
            </div>

            <div className="text-[#5C5C57] font-medium text-left">
              مبلغ به حروف: <strong className="text-[#171717]">{numberToWordsPersian(totalDebit)} {settings.currency}</strong>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#EFEFEA]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#5C5C57] bg-white border border-[#E5E5DF] hover:bg-[#F7F7F5] rounded-xl transition"
            >
              انصراف
            </button>
            <button
              type="submit"
              id="btn-submit-voucher"
              className="px-6 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-xl transition"
            >
              {voucherToEdit ? 'ذخیره تغییرات سند' : 'ثبت سند حسابداری'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

