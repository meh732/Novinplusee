import React from 'react';
import { useAccounting } from '../../context/AccountingContext';
import {
  calculateProfitAndLoss,
  calculateContactCardex,
  calculateBankCardex,
} from '../../utils/financialCalculations';
import { formatCurrency, getCurrentShamsiDate, toPersianDigits } from '../../utils/dateUtils';
import {
  Plus,
  ChevronLeft,
  ShieldAlert,
  QrCode,
  ArrowUpRight,
  FileSpreadsheet,
  CreditCard,
} from 'lucide-react';
import { NavTab } from '../layout/Sidebar';

interface DashboardViewProps {
  onNavigate: (tab: NavTab) => void;
  onOpenInvoiceModal: () => void;
  onOpenVoucherModal: () => void;
  onOpenExpenseModal: () => void;
  onOpenPaymentModal?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onNavigate,
  onOpenInvoiceModal,
  onOpenVoucherModal,
  onOpenExpenseModal,
  onOpenPaymentModal,
}) => {
  const {
    invoices,
    expenses,
    products,
    bankAccounts,
    contacts,
    vouchers,
    cheques,
    financialTransactions,
    paymentApprovals,
    dispatchOrders,
    chartOfAccounts,
    settings,
  } = useAccounting();

  const pendingPaymentApprovals = paymentApprovals.filter((p) => p.status === 'pending_manager');
  const pendingWarehouseDispatches = dispatchOrders.filter(
    (d) => d.status === 'pending_warehouse' || d.status === 'scanning'
  );

  const pnl = calculateProfitAndLoss(invoices, expenses, products, vouchers, chartOfAccounts);

  const totalCashAndBank = bankAccounts.reduce((sum, b) => {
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

  let totalReceivables = 0;
  let totalPayables = 0;

  contacts.forEach((c) => {
    const { finalBalance, finalBalanceType } = calculateContactCardex(
      c,
      invoices,
      vouchers,
      expenses,
      financialTransactions,
      cheques
    );
    if (finalBalanceType === 'بدهکار') {
      totalReceivables += finalBalance;
    } else if (finalBalanceType === 'بستانکار') {
      totalPayables += finalBalance;
    }
  });

  const lowStockProducts = products.filter((p) => p.stockQuantity <= p.reorderPoint);
  const pendingChequesList = cheques.filter((c) => c.status === 'pending');
  const recentInvoices = invoices.slice(0, 6);

  const balanceTotalScale = Math.max(1, totalReceivables + totalPayables);
  const receivableRatio = Math.round((totalReceivables / balanceTotalScale) * 100);

  const pendingPaymentsSum = pendingPaymentApprovals.reduce((s, p) => s + p.amount, 0);

  return (
    <div className="space-y-3">
      {/* Compact Unboxed Title & Action Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#171717]">
            نمای کلی مالی
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#5C5C57] tabular-nums">
            <span>{settings.companyName || 'حسابداری مَه'}</span>
            <span className="text-[#D4D4CC]" aria-hidden="true">·</span>
            <span>
              {settings.financialYear
                ? `سال مالی ${toPersianDigits(settings.financialYear)}`
                : 'دوره مالی جاری'}
            </span>
            <span className="text-[#D4D4CC]" aria-hidden="true">·</span>
            <span>{getCurrentShamsiDate()}</span>
          </div>
        </div>

        {/* 1 Dominant Primary CTA + Quiet Secondary Shortcuts */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            id="dash-btn-new-invoice"
            type="button"
            onClick={onOpenInvoiceModal}
            className="h-8 px-3 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>صدور فاکتور جدید</span>
          </button>

          <button
            id="dash-btn-open-finance"
            type="button"
            onClick={() => (onOpenPaymentModal ? onOpenPaymentModal() : onNavigate('finance'))}
            className="h-8 px-2.5 text-xs font-medium text-[#262624] bg-white hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg flex items-center gap-1 transition whitespace-nowrap"
          >
            <ArrowUpRight className="w-3.5 h-3.5 text-[#5C5C57] shrink-0" />
            <span>ثبت پرداخت</span>
          </button>

          <button
            id="dash-btn-new-voucher"
            type="button"
            onClick={onOpenVoucherModal}
            className="h-8 px-2.5 text-xs font-medium text-[#262624] bg-white hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg flex items-center gap-1 transition whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#5C5C57] shrink-0" />
            <span>سند دستی</span>
          </button>

          <button
            id="dash-btn-new-expense"
            type="button"
            onClick={onOpenExpenseModal}
            className="h-8 px-2.5 text-xs font-medium text-[#262624] bg-white hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg flex items-center gap-1 transition whitespace-nowrap"
          >
            <CreditCard className="w-3.5 h-3.5 text-[#5C5C57] shrink-0" />
            <span>ثبت هزینه</span>
          </button>
        </div>
      </div>

      {/* Pending Cartables Queue — Calm, Compact Action List */}
      {(pendingPaymentApprovals.length > 0 || pendingWarehouseDispatches.length > 0) && (
        <section className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden divide-y divide-[#EFEFEA]">
          {pendingPaymentApprovals.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('finance')}
              className="w-full text-right px-3.5 py-2.5 hover:bg-[#FAF9F5] transition flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="flex items-start sm:items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#FEF3C7]/70 text-[#B45309] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#171717]">
                    {toPersianDigits(pendingPaymentApprovals.length)} درخواست پرداخت در انتظار تایید مدیریت
                  </div>
                  <div className="text-[11px] text-[#5C5C57] tabular-nums">
                    مجموع مبلغ در انتظار تایید: {formatCurrency(pendingPaymentsSum, settings.currency)}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5C52] shrink-0 whitespace-nowrap">
                <span>ورود به کارتابل تایید</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </span>
            </button>
          )}

          {pendingWarehouseDispatches.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('warehouses')}
              className="w-full text-right px-3.5 py-2.5 hover:bg-[#FAF9F5] transition flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="flex items-start sm:items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
                  <QrCode className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#171717]">
                    {toPersianDigits(pendingWarehouseDispatches.length)} حواله خروج در کارتابل انبار
                  </div>
                  <div className="text-[11px] text-[#5C5C57]">
                    آماده اسکن کد QR طاقه‌ها و نهایی‌سازی خروج کالا
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5C52] shrink-0 whitespace-nowrap">
                <span>باز کردن کارتابل انبار</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </span>
            </button>
          )}
        </section>
      )}

      {/* Asymmetric Primary Workspace: 7-col Financial Position + 5-col Daily Watchlist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Dominant Focal Anchor: Consolidated Liquidity & Ledger Summary */}
        <section className="lg:col-span-7 bg-white rounded-xl border border-[#E5E5DF] p-3.5 sm:p-4 flex flex-col justify-between gap-3.5">
          {/* Primary Figure: Cash & Bank */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-3 border-b border-[#EFEFEA]">
            <div>
              <div className="text-[11px] font-medium text-[#5C5C57]">موجودی کل نقد و بانک</div>
              <div className="text-xl sm:text-2xl font-extrabold text-[#171717] tabular-nums tracking-tight mt-0.5">
                {formatCurrency(totalCashAndBank, settings.currency)}
              </div>
              <div className="text-[11px] text-[#8A8A82] mt-0.5">
                جمع موجودی {toPersianDigits(bankAccounts.length)} حساب بانکی، صندوق و کارتخوان فعال
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('banks')}
              className="self-start inline-flex items-center gap-1 text-xs font-semibold text-[#0F5C52] hover:underline whitespace-nowrap"
            >
              <span>مشاهده حساب‌ها و کاردکس</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 3-Column Hairline Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-0 sm:divide-x sm:divide-x-reverse sm:divide-[#EFEFEA]">
            <button
              type="button"
              onClick={() => onNavigate('contacts')}
              className="text-right sm:pl-4 group"
            >
              <div className="text-[11px] text-[#5C5C57] group-hover:text-[#171717] transition">
                مطالبات از مشتریان
              </div>
              <div className="text-base font-bold text-[#0F5C52] tabular-nums mt-0.5">
                {formatCurrency(totalReceivables, settings.currency)}
              </div>
              <div className="text-[10.5px] text-[#8A8A82]">حساب‌های دریافتنی</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('contacts')}
              className="text-right sm:px-5 group"
            >
              <div className="text-xs text-[#5C5C57] group-hover:text-[#171717] transition">
                بدهی به تامین‌کنندگان
              </div>
              <div className="text-lg font-bold text-[#B91C1C] tabular-nums mt-1">
                {formatCurrency(totalPayables, settings.currency)}
              </div>
              <div className="text-[11px] text-[#8A8A82] mt-1">حساب‌های پرداختنی</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-right sm:pr-5 group"
            >
              <div className="text-xs text-[#5C5C57] group-hover:text-[#171717] transition">
                سود خالص دوره مالی
              </div>
              <div
                className={`text-lg font-bold tabular-nums mt-1 ${
                  pnl.netProfit >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                }`}
              >
                {formatCurrency(pnl.netProfit, settings.currency)}
              </div>
              <div className="text-[11px] text-[#8A8A82] tabular-nums mt-1">
                فروش خالص: {formatCurrency(pnl.netSales, settings.currency)}
              </div>
            </button>
          </div>

          {/* Subtle Visual Proportion Bar */}
          <div className="pt-4 border-t border-[#EFEFEA] space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#5C5C57]">
              <span>نسبت مطالبات به بدهی‌ها</span>
              <span className="tabular-nums">
                {toPersianDigits(receivableRatio)}٪ طلب · {toPersianDigits(100 - receivableRatio)}٪ بدهی
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#EFEFEA] overflow-hidden flex">
              <div
                className="h-full bg-[#0F5C52] transition-all duration-300"
                style={{ width: `${receivableRatio}%` }}
              />
              <div
                className="h-full bg-[#D97706]/70 transition-all duration-300"
                style={{ width: `${100 - receivableRatio}%` }}
              />
            </div>
          </div>
        </section>

        {/* Secondary Column: Daily Operational Watchlist (Flat Hairline Rows, Zero Nested Cards) */}
        <aside className="lg:col-span-5 bg-white rounded-2xl border border-[#E5E5DF] flex flex-col justify-between overflow-hidden">
          {/* Pending Cheques */}
          <div className="p-5 flex-1">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-[#171717]">چک‌های در جریان</h3>
              <button
                type="button"
                onClick={() => onNavigate('finance')}
                className="text-xs font-medium text-[#0F5C52] hover:underline"
              >
                مشاهده همه ({toPersianDigits(pendingChequesList.length)})
              </button>
            </div>

            {pendingChequesList.length === 0 ? (
              <p className="text-xs text-[#8A8A82] py-4">
                چک در جریانی ثبت نشده است.
              </p>
            ) : (
              <div className="divide-y divide-[#EFEFEA]">
                {pendingChequesList.slice(0, 3).map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => onNavigate('finance')}
                    className="w-full py-2.5 flex items-center justify-between gap-3 text-right hover:bg-[#FAF9F5] -mx-2 px-2 rounded-lg transition"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#171717] truncate">
                        {ch.contactName}
                      </div>
                      <div className="text-[11px] text-[#8A8A82] mt-0.5 tabular-nums">
                        {ch.type === 'receive' ? 'دریافتی' : 'پرداختی'} · {ch.bankName} · سررسید {ch.dueDate}
                      </div>
                    </div>
                    <div className="text-xs font-bold text-[#171717] tabular-nums shrink-0">
                      {formatCurrency(ch.amount, settings.currency)}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Low Stock Watchlist */}
          <div className="p-5 border-t border-[#EFEFEA] bg-[#FBFBF9]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-[#171717]">نیازمند شارژ انبار</h3>
              <button
                type="button"
                onClick={() => onNavigate('products')}
                className="text-xs font-medium text-[#0F5C52] hover:underline"
              >
                لیست کالاها
              </button>
            </div>

            {lowStockProducts.length === 0 ? (
              <p className="text-xs text-[#8A8A82] py-2">
                موجودی تمام کالاها بالاتر از نقطه سفارش است.
              </p>
            ) : (
              <div className="divide-y divide-[#EFEFEA]">
                {lowStockProducts.slice(0, 3).map((p) => (
                  <div
                    key={p.id}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#171717] truncate">{p.title}</div>
                      <div className="text-[11px] text-[#8A8A82] tabular-nums">
                        حداقل مجاز: {toPersianDigits(p.reorderPoint)} {p.unit}
                      </div>
                    </div>
                    <div className="font-bold text-[#B45309] tabular-nums shrink-0">
                      {toPersianDigits(p.stockQuantity)} {p.unit}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Full-Width Recent Invoices Ledger */}
      <section className="bg-white rounded-2xl border border-[#E5E5DF] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EFEFEA] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#171717]">آخرین فاکتورهای ثبت‌شده</h3>
            <p className="text-[11px] text-[#8A8A82] mt-0.5">
              مرور سریع آخرین عملیات خرید، فروش و وضعیت تسویه
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('invoices')}
            className="text-xs font-semibold text-[#0F5C52] hover:underline flex items-center gap-1 whitespace-nowrap"
          >
            <span>همه فاکتورها</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        {recentInvoices.length === 0 ? (
          <div className="py-12 px-5 text-center space-y-3">
            <p className="text-sm text-[#5C5C57]">هنوز فاکتوری ثبت نشده است.</p>
            <button
              type="button"
              onClick={onOpenInvoiceModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white text-xs font-semibold rounded-xl transition"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت اولین فاکتور</span>
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Clean List */}
            <div className="sm:hidden divide-y divide-[#EFEFEA] px-4">
              {recentInvoices.map((inv) => {
                const typeLabel =
                  inv.type === 'sales'
                    ? 'فروش'
                    : inv.type === 'purchase'
                    ? 'خرید'
                    : inv.type === 'sales_return'
                    ? 'برگشت فروش'
                    : 'برگشت خرید';
                const isFullySettled = inv.settlement.creditAmount === 0;
                return (
                  <div key={inv.id} className="py-3.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#171717] truncate">{inv.contactName}</div>
                      <div className="text-[11px] text-[#8A8A82] mt-0.5 tabular-nums">
                        شماره {toPersianDigits(inv.invoiceNumber)} · {typeLabel} · {inv.date}
                      </div>
                    </div>
                    <div className="text-left shrink-0">
                      <div className="font-bold text-[#171717] tabular-nums">
                        {formatCurrency(inv.grandTotal, settings.currency)}
                      </div>
                      <div
                        className={`text-[11px] font-medium mt-0.5 ${
                          isFullySettled ? 'text-[#15803D]' : 'text-[#B45309]'
                        }`}
                      >
                        {isFullySettled ? 'تسویه‌شده' : 'مانده نسیه'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Crisp Ledger Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#FBFBF9] text-[#5C5C57] border-b border-[#EFEFEA]">
                  <tr>
                    <th className="py-3 px-5 font-medium">شماره</th>
                    <th className="py-3 px-4 font-medium">نوع</th>
                    <th className="py-3 px-4 font-medium">طرف‌حساب</th>
                    <th className="py-3 px-4 font-medium">تاریخ</th>
                    <th className="py-3 px-4 font-medium">مبلغ کل</th>
                    <th className="py-3 px-5 font-medium">وضعیت تسویه</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {recentInvoices.map((inv) => {
                    const typeLabel =
                      inv.type === 'sales'
                        ? 'فروش'
                        : inv.type === 'purchase'
                        ? 'خرید'
                        : inv.type === 'sales_return'
                        ? 'برگشت فروش'
                        : 'برگشت خرید';

                    const isFullySettled = inv.settlement.creditAmount === 0;

                    return (
                      <tr key={inv.id} className="hover:bg-[#FAF9F5] transition">
                        <td className="py-3 px-5 font-medium text-[#171717] tabular-nums">
                          #{toPersianDigits(inv.invoiceNumber)}
                        </td>
                        <td className="py-3 px-4 text-[#5C5C57] font-medium">{typeLabel}</td>
                        <td className="py-3 px-4 text-[#171717] font-medium max-w-[220px] truncate">
                          {inv.contactName}
                        </td>
                        <td className="py-3 px-4 text-[#8A8A82] tabular-nums">{inv.date}</td>
                        <td className="py-3 px-4 font-bold text-[#171717] tabular-nums">
                          {formatCurrency(inv.grandTotal, settings.currency)}
                        </td>
                        <td className="py-3 px-5">
                          {isFullySettled ? (
                            <span className="text-[#15803D] font-medium">تسویه‌شده</span>
                          ) : (
                            <span className="text-[#B45309] font-medium tabular-nums">
                              نسیه ({formatCurrency(inv.settlement.creditAmount, settings.currency)})
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
