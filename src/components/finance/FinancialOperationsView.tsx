import React, { useState, useMemo } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { ChequeRecord, PaymentApprovalRequest } from '../../types/accounting';
import {
  formatCurrency,
  getCurrentShamsiDate,
  toPersianDigits,
  numberToWordsPersian
} from '../../utils/dateUtils';
import { evaluateChequeDueAlerts } from '../../utils/chequeUtils';
import { ReceiptPaymentModal } from './ReceiptPaymentModal';
import { TransferModal } from './TransferModal';
import { ChequeModal } from './ChequeModal';
import { ChequeActionModal, ChequeLifecycleAction } from './ChequeActionModal';
import { ChequeBookSection } from './ChequeBookSection';
import {
  Coins,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  FileCheck2,
  Search,
  CheckCircle2,
  Clock,
  XCircle,
  Building2,
  User,
  CreditCard,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  UserCheck,
  AlertCircle,
  Check,
  X
} from 'lucide-react';

export const FinancialOperationsView: React.FC = () => {
  const {
    cheques,
    financialTransactions,
    deleteFinancialTransaction,
    paymentApprovals,
    approvePaymentRequest,
    rejectPaymentRequest,
    deletePaymentApproval,
    bankAccounts,
    settings,
  } = useAccounting();

  const pendingApprovals = useMemo(
    () => paymentApprovals.filter((p) => p.status === 'pending_manager'),
    [paymentApprovals]
  );

  const dueChequeAlertSummary = useMemo(
    () =>
      evaluateChequeDueAlerts(
        cheques,
        getCurrentShamsiDate(),
        settings.botBackup?.chequeAlertStages
      ),
    [cheques, settings.botBackup?.chequeAlertStages]
  );

  // Navigation & Sub-tabs
  const [activeSubTab, setActiveSubTab] = useState<
    | 'all'
    | 'cheque_book'
    | 'payment_approvals'
    | 'receipts'
    | 'payments'
    | 'transfers'
    | 'incoming_cheques'
    | 'outgoing_cheques'
  >('all');

  const [approvalFilter, setApprovalFilter] = useState<'pending_manager' | 'approved' | 'rejected' | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Inline feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4500);
  };

  // Per-request manager review state (source account override, notes, inline reject input)
  const [managerReviewerName, setManagerReviewerName] = useState<string>('مدیریت');
  const [reviewNotesMap, setReviewNotesMap] = useState<Record<string, string>>({});
  const [sourceAccountMap, setSourceAccountMap] = useState<Record<string, string>>({});
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Modals state
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isChequeModalOpen, setIsChequeModalOpen] = useState(false);
  const [chequeModalType, setChequeModalType] = useState<'receive' | 'payment'>('receive');
  const [editingCheque, setEditingCheque] = useState<ChequeRecord | undefined>(undefined);

  // Cheque Action Modal (all 5 lifecycle operations)
  const [activeChequeAction, setActiveChequeAction] = useState<{
    cheque: ChequeRecord;
    action: ChequeLifecycleAction;
  } | null>(null);

  // Financial Stats & Metrics
  const stats = useMemo(() => {
    const totalReceipts = financialTransactions
      .filter((t) => t.type === 'receipt')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalPayments = financialTransactions
      .filter((t) => t.type === 'payment')
      .reduce((sum, t) => sum + t.amount, 0);

    const pendingApprovalsTotal = pendingApprovals.reduce((sum, p) => sum + p.amount, 0);

    const pendingIncomingCheques = cheques
      .filter((c) => c.type === 'receive' && (c.status === 'pending' || c.status === 'deposited'))
      .reduce((sum, c) => sum + c.amount, 0);

    const pendingOutgoingCheques = cheques
      .filter((c) => c.type === 'payment' && c.status === 'pending')
      .reduce((sum, c) => sum + c.amount, 0);

    return {
      totalReceipts,
      totalPayments,
      pendingApprovalsTotal,
      pendingIncomingCheques,
      pendingOutgoingCheques,
    };
  }, [financialTransactions, cheques, pendingApprovals]);

  // Filtered Payment Approvals
  const filteredApprovals = useMemo(() => {
    return paymentApprovals.filter((req) => {
      if (activeSubTab === 'all') {
        if (req.status !== 'pending_manager') return false;
      } else if (activeSubTab === 'payment_approvals') {
        if (approvalFilter !== 'all' && req.status !== approvalFilter) return false;
      } else {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          String(req.requestNumber).includes(q) ||
          req.title?.toLowerCase().includes(q) ||
          req.description?.toLowerCase().includes(q) ||
          req.contactName?.toLowerCase().includes(q) ||
          req.requestedBy?.toLowerCase().includes(q) ||
          req.sourceAccountTitle?.toLowerCase().includes(q) ||
          req.trackingNumber?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [paymentApprovals, activeSubTab, approvalFilter, searchQuery]);

  // Filtered Financial Transactions
  const filteredTransactions = useMemo(() => {
    return financialTransactions.filter((tx) => {
      if (activeSubTab === 'receipts' && tx.type !== 'receipt') return false;
      if (activeSubTab === 'payments' && tx.type !== 'payment') return false;
      if (activeSubTab === 'transfers' && tx.type !== 'transfer') return false;
      if (
        activeSubTab === 'cheque_book' ||
        activeSubTab === 'incoming_cheques' ||
        activeSubTab === 'outgoing_cheques' ||
        activeSubTab === 'payment_approvals'
      ) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = tx.title?.toLowerCase().includes(q);
        const matchDesc = tx.description?.toLowerCase().includes(q);
        const matchContact = tx.contactName?.toLowerCase().includes(q);
        const matchTracking = tx.trackingNumber?.toLowerCase().includes(q);
        const matchSrc = tx.sourceAccountTitle?.toLowerCase().includes(q);
        const matchDest = tx.destinationAccountTitle?.toLowerCase().includes(q);
        return matchTitle || matchDesc || matchContact || matchTracking || matchSrc || matchDest;
      }
      return true;
    });
  }, [financialTransactions, activeSubTab, searchQuery]);

  const handleApproveRequest = (req: PaymentApprovalRequest) => {
    const res = approvePaymentRequest(req.id, {
      reviewedBy: managerReviewerName.trim() || 'مدیریت',
      reviewNotes: reviewNotesMap[req.id],
      sourceAccountId: sourceAccountMap[req.id] || req.sourceAccountId,
    });
    showFeedback(res.success ? 'success' : 'error', res.message);
  };

  const handleRejectRequest = (req: PaymentApprovalRequest) => {
    const res = rejectPaymentRequest(
      req.id,
      reviewNotesMap[req.id] || 'رد شده توسط مدیریت',
      managerReviewerName.trim() || 'مدیریت'
    );
    setRejectingId(null);
    showFeedback(res.success ? 'success' : 'error', res.message);
  };

  return (
    <div className="space-y-3">
      {/* Compact Header & Focused Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#171717]">
            امور مالی و کارتابل پرداخت
          </h2>
          <p className="text-[11px] text-[#5C5C57]">
            دریافت و پرداخت‌ها، تایید نهایی مدیریت، انتقال بین حساب‌ها و مدیریت چک‌های صیادی
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            id="btn-open-payment"
            type="button"
            onClick={() => setIsPaymentModalOpen(true)}
            className="h-8 px-3 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            <span>ثبت پرداخت (کارتابل)</span>
          </button>

          <button
            id="btn-open-receipt"
            type="button"
            onClick={() => setIsReceiptModalOpen(true)}
            className="h-8 px-2.5 text-xs font-medium text-[#262624] bg-white hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <ArrowDownLeft className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
            <span>دریافت وجه</span>
          </button>

          <button
            id="btn-open-transfer"
            type="button"
            onClick={() => setIsTransferModalOpen(true)}
            className="h-8 px-2.5 text-xs font-medium text-[#262624] bg-white hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-[#5C5C57] shrink-0" />
            <span>انتقال داخلی</span>
          </button>

          <button
            id="btn-open-cheque-receive"
            type="button"
            onClick={() => {
              setEditingCheque(undefined);
              setChequeModalType('receive');
              setIsChequeModalOpen(true);
            }}
            className="h-8 px-2.5 text-xs font-medium text-[#262624] bg-white hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <FileCheck2 className="w-3.5 h-3.5 text-[#0F5C52] shrink-0" />
            <span>چک دریافتی</span>
          </button>

          <button
            id="btn-open-cheque-payment"
            type="button"
            onClick={() => {
              setEditingCheque(undefined);
              setChequeModalType('payment');
              setIsChequeModalOpen(true);
            }}
            className="h-8 px-2.5 text-xs font-medium text-[#262624] bg-white hover:bg-[#F2F2EE] border border-[#E5E5DF] rounded-lg flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <CreditCard className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
            <span>چک صادره کارفرما</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Notice */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#ECF5F3] border-[#0F5C52]/20 text-[#0F5C52]'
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
          <button type="button" onClick={() => setFeedback(null)} className="p-1 hover:bg-black/5 rounded">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Pending Manager Approvals Strip (Calm, Uncluttered) */}
      {pendingApprovals.length > 0 && activeSubTab !== 'payment_approvals' && (
        <div className="px-5 py-4 rounded-2xl bg-white border border-[#E5E5DF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#FEF3C7]/70 text-[#B45309] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <div className="font-semibold text-sm text-[#171717]">
                {toPersianDigits(pendingApprovals.length)} درخواست پرداخت منتظر تایید نهایی مدیریت است
              </div>
              <div className="text-xs text-[#5C5C57] mt-0.5 tabular-nums">
                جمع مبلغ در انتظار: {formatCurrency(stats.pendingApprovalsTotal, settings.currency)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveSubTab('payment_approvals')}
            className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold transition shrink-0 whitespace-nowrap"
          >
            بررسی و تایید پرداخت‌ها
          </button>
        </div>
      )}

      {/* Single Cohesive Horizontal Ledger Strip (Replaces 4 Equal Boxes) */}
      <section className="bg-white rounded-2xl border border-[#E5E5DF] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#EFEFEA] overflow-hidden">
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#5C5C57]">مجموع دریافتی‌ها</div>
          <div className="text-lg font-bold text-[#15803D] tabular-nums mt-1">
            {formatCurrency(stats.totalReceipts, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] mt-1 tabular-nums">
            {toPersianDigits(financialTransactions.filter((t) => t.type === 'receipt').length)} فقره ثبت‌شده
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#5C5C57]">پرداخت‌های تاییدشده</div>
          <div className="text-lg font-bold text-[#171717] tabular-nums mt-1">
            {formatCurrency(stats.totalPayments, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] mt-1 tabular-nums">
            {toPersianDigits(financialTransactions.filter((t) => t.type === 'payment').length)} فقره ·{' '}
            <span className={pendingApprovals.length > 0 ? 'text-[#B45309] font-medium' : ''}>
              {toPersianDigits(pendingApprovals.length)} منتظر تایید
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#5C5C57]">چک‌های دریافتنی (جاری)</div>
          <div className="text-lg font-bold text-[#0F5C52] tabular-nums mt-1">
            {formatCurrency(stats.pendingIncomingCheques, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] mt-1 tabular-nums">
            {toPersianDigits(
              cheques.filter((c) => c.type === 'receive' && (c.status === 'pending' || c.status === 'deposited')).length
            )}{' '}
            فقره (صندوق + خوابانده‌شده)
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#5C5C57]">چک‌های صادره کارفرما</div>
          <div className="text-lg font-bold text-[#B45309] tabular-nums mt-1">
            {formatCurrency(stats.pendingOutgoingCheques, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] mt-1 tabular-nums">
            {toPersianDigits(cheques.filter((c) => c.type === 'payment' && c.status === 'pending').length)} چک در جریان
          </div>
        </div>
      </section>

      {/* Clean Segmented Tabs & Search Bar */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-[#EFEFEA] p-1 rounded-xl overflow-x-auto scrollbar-none">
            {[
              {
                id: 'all',
                label: 'همه',
                count: financialTransactions.length + cheques.length + pendingApprovals.length,
              },
              {
                id: 'cheque_book',
                label: 'دفتر چک کامل',
                count: cheques.length,
                attention: dueChequeAlertSummary.allAlerts.length > 0 ? dueChequeAlertSummary.allAlerts.length : undefined,
              },
              {
                id: 'payment_approvals',
                label: 'کارتابل تایید پرداخت',
                count: paymentApprovals.length,
                attention: pendingApprovals.length,
              },
              {
                id: 'receipts',
                label: 'دریافت‌ها',
                count: financialTransactions.filter((t) => t.type === 'receipt').length,
              },
              {
                id: 'payments',
                label: 'پرداخت‌های تاییدشده',
                count: financialTransactions.filter((t) => t.type === 'payment').length,
              },
              {
                id: 'transfers',
                label: 'انتقال داخلی',
                count: financialTransactions.filter((t) => t.type === 'transfer').length,
              },
              {
                id: 'incoming_cheques',
                label: 'چک دریافتی',
                count: cheques.filter((c) => c.type === 'receive').length,
              },
              {
                id: 'outgoing_cheques',
                label: 'چک صادره کارفرما',
                count: cheques.filter((c) => c.type === 'payment').length,
              },
            ].map((tab) => {
              const isActive = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={tab.id === 'payment_approvals' ? 'tab-payment-approvals' : undefined}
                  type="button"
                  onClick={() => setActiveSubTab(tab.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs whitespace-nowrap transition flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-white text-[#171717] font-semibold shadow-2xs'
                      : 'text-[#5C5C57] hover:text-[#171717] font-medium'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.attention ? (
                    <span className="text-[11px] font-bold text-[#B91C1C] tabular-nums">
                      ({toPersianDigits(tab.attention)})
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#8A8A82] tabular-nums">
                      {toPersianDigits(tab.count)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-64 shrink-0">
            <Search className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو در کارتابل، تراکنش یا چک..."
              className="ledger-input !pr-9 !py-2 !text-xs"
            />
          </div>
        </div>

        {/* Contextual Sub-filters */}
        {activeSubTab === 'payment_approvals' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1 text-xs">
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
              <span className="text-[#8A8A82] shrink-0">فیلتر وضعیت:</span>
              {[
                { id: 'all', label: 'همه' },
                { id: 'pending_manager', label: `منتظر تایید (${toPersianDigits(pendingApprovals.length)})` },
                { id: 'approved', label: 'تاییدشده' },
                { id: 'rejected', label: 'ردشده' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setApprovalFilter(f.id as any)}
                  className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap transition ${
                    approvalFilter === f.id
                      ? 'bg-[#171717] text-white font-medium'
                      : 'text-[#5C5C57] hover:bg-[#EFEFEA]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label className="text-[#5C5C57] shrink-0">نام مدیر تاییدکننده:</label>
              <input
                type="text"
                value={managerReviewerName}
                onChange={(e) => setManagerReviewerName(e.target.value)}
                className="ledger-input !py-1.5 !w-36 !text-xs"
              />
            </div>
          </div>
        )}
      </div>

      {/* Main Content Sections */}
      <div className="space-y-6">
        {/* Section 0: Management Payment Approval Cartable (Clean Flat Hairline Rows) */}
        {(activeSubTab === 'payment_approvals' || (activeSubTab === 'all' && filteredApprovals.length > 0)) && (
          <section className="bg-white rounded-2xl border border-[#E5E5DF] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EFEFEA] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm text-[#171717]">
                  کارتابل تایید پرداخت مدیریت ({toPersianDigits(filteredApprovals.length)})
                </h3>
                <p className="text-[11px] text-[#8A8A82] mt-0.5">
                  پرداخت‌های ثبت‌شده توسط حسابدار تنها پس از تایید نهایی مدیر در سند دوبل ثبت می‌شوند.
                </p>
              </div>
              {activeSubTab === 'all' && (
                <button
                  type="button"
                  onClick={() => setActiveSubTab('payment_approvals')}
                  className="text-xs font-semibold text-[#0F5C52] hover:underline whitespace-nowrap"
                >
                  تاریخچه کامل
                </button>
              )}
            </div>

            {filteredApprovals.length === 0 ? (
              <div className="py-12 px-5 text-center text-xs text-[#8A8A82] space-y-2">
                <div className="font-semibold text-[#5C5C57]">درخواستی در کارتابل تایید وجود ندارد</div>
                <p>با زدن دکمه «ثبت پرداخت» درخواست جدید برای تایید مدیر در این لیست ظاهر می‌شود.</p>
              </div>
            ) : (
              <div className="divide-y divide-[#EFEFEA]">
                {filteredApprovals.map((req) => {
                  const isPending = req.status === 'pending_manager';
                  const isApproved = req.status === 'approved';
                  const isRejected = req.status === 'rejected';
                  const chosenSourceId =
                    sourceAccountMap[req.id] || req.sourceAccountId || bankAccounts[0]?.id || '';
                  const isConfirmingDelete = confirmDeleteKey === `appr-${req.id}`;

                  return (
                    <div
                      key={req.id}
                      className={`p-5 transition space-y-4 ${isPending ? 'bg-[#FDFCFA]' : 'bg-white'}`}
                    >
                      {/* Top Line: Title + Counterparty + Amount */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-[#5C5C57] tabular-nums">
                              درخواست #{toPersianDigits(req.requestNumber)}
                            </span>
                            <span className="text-[#D4D4CC]" aria-hidden="true">·</span>
                            {isPending && (
                              <span className="font-semibold text-[#B45309]">منتظر تایید مدیریت</span>
                            )}
                            {isApproved && (
                              <span className="font-semibold text-[#15803D] tabular-nums">
                                تایید نهایی و ثبت‌شده (سند #{toPersianDigits(req.finalTransactionNumber || '')})
                              </span>
                            )}
                            {isRejected && (
                              <span className="font-semibold text-[#B91C1C]">رد شده توسط مدیریت</span>
                            )}
                            <span className="text-[#D4D4CC]" aria-hidden="true">·</span>
                            <span className="text-[#8A8A82] tabular-nums">{req.date}</span>
                          </div>

                          <h4 className="font-bold text-base text-[#171717]">
                            {req.title}{' '}
                            <span className="font-normal text-[#5C5C57]">
                              به {req.contactName || 'طرف‌حساب عمومی'}
                            </span>
                          </h4>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C5C57]">
                            <span>ثبت‌کننده: <strong className="text-[#171717] font-medium">{req.requestedBy}</strong></span>
                            <span className="text-[#D4D4CC]" aria-hidden="true">·</span>
                            <span>حساب پیشنهادی: <strong className="text-[#171717] font-medium">{req.sourceAccountTitle || 'حساب بانکی'}</strong></span>
                            <span className="text-[#D4D4CC]" aria-hidden="true">·</span>
                            <span>
                              روش: {req.paymentMethod === 'cash' ? 'صندوق نقدی' : req.paymentMethod === 'pos' ? 'کارتخوان' : 'بانک/حواله'}
                              {req.trackingNumber ? ` · پیگیری ${req.trackingNumber}` : ''}
                            </span>
                          </div>

                          {req.description && (
                            <p className="text-xs text-[#5C5C57] pt-1">بابت: {req.description}</p>
                          )}
                        </div>

                        <div className="sm:text-left shrink-0">
                          <div className="text-xl font-extrabold text-[#171717] tabular-nums">
                            {formatCurrency(req.amount, settings.currency)}
                          </div>
                          <div className="text-[11px] text-[#0F5C52] font-medium mt-0.5">
                            {numberToWordsPersian(req.amount)} {settings.currency}
                          </div>
                        </div>
                      </div>

                      {/* Manager Review Controls (when pending) */}
                      {isPending ? (
                        <div className="pt-3 border-t border-[#EFEFEA] flex flex-col lg:flex-row lg:items-end justify-between gap-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                            <div>
                              <label className="ledger-label !text-[11px]">
                                برداشت از حساب بانکی / صندوق
                              </label>
                              <select
                                value={chosenSourceId}
                                onChange={(e) =>
                                  setSourceAccountMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                                }
                                className="ledger-input !py-2 !text-xs"
                              >
                                {bankAccounts.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.title}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="ledger-label !text-[11px]">
                                یادداشت مدیر یا علت رد (اختیاری)
                              </label>
                              <input
                                type="text"
                                value={reviewNotesMap[req.id] || ''}
                                onChange={(e) =>
                                  setReviewNotesMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                                }
                                placeholder="مثلاً تایید شد / نیاز به فاکتور"
                                className="ledger-input !py-2 !text-xs"
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleApproveRequest(req)}
                              className="flex-1 lg:flex-none h-10 px-5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                            >
                              <Check className="w-4 h-4" />
                              <span>تایید نهایی و ثبت سند</span>
                            </button>

                            {rejectingId === req.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleRejectRequest(req)}
                                  className="h-10 px-3.5 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-xl text-xs font-semibold whitespace-nowrap"
                                >
                                  تایید رد
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRejectingId(null)}
                                  className="h-10 px-3 bg-[#EFEFEA] text-[#262624] rounded-xl text-xs font-medium"
                                >
                                  لغو
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setRejectingId(req.id)}
                                className="h-10 px-4 bg-white hover:bg-[#FEF2F2] text-[#B91C1C] border border-[#E5E5DF] hover:border-[#FECACA] rounded-xl text-xs font-medium transition whitespace-nowrap"
                              >
                                رد درخواست
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EFEFEA] text-xs text-[#5C5C57]">
                          <div>
                            بررسی‌شده توسط <strong className="text-[#171717] font-medium">{req.reviewedBy || 'مدیریت'}</strong> ·{' '}
                            <span className="tabular-nums">{req.reviewedAt || req.date}</span>
                            {req.reviewNotes ? ` · ${req.reviewNotes}` : ''}
                          </div>

                          {isRejected &&
                            (isConfirmingDelete ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    deletePaymentApproval(req.id);
                                    setConfirmDeleteKey(null);
                                  }}
                                  className="px-2.5 py-1 bg-[#B91C1C] text-white rounded-lg font-medium text-[11px]"
                                >
                                  حذف شود
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="px-2.5 py-1 bg-[#EFEFEA] text-[#262624] rounded-lg text-[11px]"
                                >
                                  انصراف
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(`appr-${req.id}`)}
                                className="p-1.5 text-[#8A8A82] hover:text-[#B91C1C] rounded-lg transition"
                                title="حذف درخواست رد شده"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Section 1: Financial Transactions (Receipts, Payments, Transfers) */}
        {(activeSubTab === 'all' ||
          activeSubTab === 'receipts' ||
          activeSubTab === 'payments' ||
          activeSubTab === 'transfers') &&
          filteredTransactions.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-3.5 sm:p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Coins className="w-4 h-4 text-indigo-600" />
                  <h3 className="font-bold text-xs sm:text-sm text-slate-800">
                    تراکنش‌های ثبت‌شده دریافت، پرداخت تاییدشده و انتقال ({toPersianDigits(filteredTransactions.length)})
                  </h3>
                </div>
              </div>

              {/* Mobile Card List */}
              <div className="md:hidden divide-y divide-slate-100">
                {filteredTransactions.map((tx) => {
                  const isRec = tx.type === 'receipt';
                  const isPay = tx.type === 'payment';
                  const isTrf = tx.type === 'transfer';
                  const isConfirming = confirmDeleteKey === `tx-${tx.id}`;

                  return (
                    <div key={tx.id} className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              isRec
                                ? 'bg-emerald-100 text-emerald-800'
                                : isPay
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {isRec ? 'دریافت' : isPay ? 'پرداخت' : 'انتقال'}
                          </span>
                          <span className="font-mono font-bold text-xs text-slate-800">#{tx.transactionNumber}</span>
                          <span className="text-[11px] font-mono text-slate-400">{tx.date}</span>
                        </div>

                        <div
                          className={`font-mono font-bold text-sm ${
                            isRec ? 'text-emerald-600' : isPay ? 'text-rose-600' : 'text-blue-600'
                          }`}
                        >
                          {formatCurrency(tx.amount, settings.currency)}
                        </div>
                      </div>

                      <div className="text-xs text-slate-800 font-bold">
                        {tx.contactName || (isTrf ? 'انتقال بین حساب‌ها' : 'طرف‌حساب عمومی')}
                      </div>

                      <div className="text-[11px] text-slate-600">
                        {isTrf
                          ? `${tx.sourceAccountTitle} ← ${tx.destinationAccountTitle}`
                          : tx.destinationAccountTitle || tx.sourceAccountTitle || 'حساب بانکی'}
                        {tx.trackingNumber ? ` • پیگیری ${tx.trackingNumber}` : ''}
                      </div>

                      {tx.description && <p className="text-[11px] text-slate-500">{tx.description}</p>}

                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-1.5">
                          {tx.voucherId && (
                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              سند دوبل صادر شد
                            </span>
                          )}
                          {tx.approvedBy && (
                            <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                              تایید: {tx.approvedBy}
                            </span>
                          )}
                        </div>

                        {isConfirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => {
                                deleteFinancialTransaction(tx.id);
                                setConfirmDeleteKey(null);
                              }}
                              className="px-2.5 py-1 bg-rose-600 text-white rounded-lg text-[11px] font-bold"
                            >
                              حذف و ابطال سند
                            </button>
                            <button
                              onClick={() => setConfirmDeleteKey(null)}
                              className="px-2 py-1 bg-slate-200 text-slate-700 rounded-lg text-[11px]"
                            >
                              لغو
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteKey(`tx-${tx.id}`)}
                            className="p-2 text-slate-400 hover:text-rose-600 rounded-lg"
                            title="حذف تراکنش"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100/75 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3">نوع عملیات</th>
                      <th className="p-3">شماره / تاریخ</th>
                      <th className="p-3">طرف‌حساب</th>
                      <th className="p-3">حساب واریز / برداشت</th>
                      <th className="p-3">شرح تراکنش</th>
                      <th className="p-3">کد پیگیری</th>
                      <th className="p-3 text-left">مبلغ ({settings.currency})</th>
                      <th className="p-3 text-center">سند / تایید</th>
                      <th className="p-3 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTransactions.map((tx) => {
                      const isRec = tx.type === 'receipt';
                      const isPay = tx.type === 'payment';
                      const isTrf = tx.type === 'transfer';
                      const isConfirming = confirmDeleteKey === `tx-${tx.id}`;

                      return (
                        <tr key={tx.id} className="hover:bg-slate-50/80 transition">
                          <td className="p-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isRec
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                  : isPay
                                  ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                  : 'bg-blue-100 text-blue-800 border border-blue-200'
                              }`}
                            >
                              {isRec && <ArrowDownLeft className="w-3 h-3 text-emerald-600" />}
                              {isPay && <ArrowUpRight className="w-3 h-3 text-rose-600" />}
                              {isTrf && <ArrowLeftRight className="w-3 h-3 text-blue-600" />}
                              <span>{isRec ? 'دریافت وجه' : isPay ? 'پرداخت وجه' : 'انتقال داخلی'}</span>
                            </span>
                          </td>

                          <td className="p-3 whitespace-nowrap">
                            <div className="font-bold text-slate-800 font-mono">#{tx.transactionNumber}</div>
                            <div className="text-[11px] text-slate-400 font-mono">{tx.date}</div>
                          </td>

                          <td className="p-3 whitespace-nowrap font-medium text-slate-800">
                            {tx.contactName || (isTrf ? 'انتقال بین حساب‌ها' : 'طرف‌حساب عمومی')}
                          </td>

                          <td className="p-3 whitespace-nowrap text-slate-600">
                            {isTrf ? (
                              <div className="text-[11px]">
                                <span className="text-rose-600">{tx.sourceAccountTitle}</span>
                                <span className="mx-1 text-slate-400">←</span>
                                <span className="text-emerald-600">{tx.destinationAccountTitle}</span>
                              </div>
                            ) : (
                              <span>{tx.destinationAccountTitle || tx.sourceAccountTitle || 'حساب بانکی'}</span>
                            )}
                          </td>

                          <td className="p-3 text-slate-600 max-w-xs truncate" title={tx.description}>
                            {tx.description}
                          </td>

                          <td className="p-3 whitespace-nowrap font-mono text-slate-500 text-[11px]">
                            {tx.trackingNumber || '-'}
                          </td>

                          <td className="p-3 whitespace-nowrap text-left font-bold font-mono text-xs">
                            <span
                              className={
                                isRec ? 'text-emerald-600' : isPay ? 'text-rose-600' : 'text-blue-600'
                              }
                            >
                              {formatCurrency(tx.amount, settings.currency)}
                            </span>
                          </td>

                          <td className="p-3 whitespace-nowrap text-center">
                            <div className="flex flex-col items-center gap-1">
                              {tx.voucherId ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  <span>صادر شد</span>
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400">-</span>
                              )}
                              {tx.approvedBy && (
                                <span className="text-[10px] font-bold text-indigo-700">
                                  تایید: {tx.approvedBy}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="p-3 whitespace-nowrap text-center">
                            {isConfirming ? (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  onClick={() => {
                                    deleteFinancialTransaction(tx.id);
                                    setConfirmDeleteKey(null);
                                  }}
                                  className="px-2 py-1 bg-rose-600 text-white rounded text-[10px] font-bold"
                                >
                                  حذف
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[10px]"
                                >
                                  لغو
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => setConfirmDeleteKey(`tx-${tx.id}`)}
                                title="حذف تراکنش و ابطال سند"
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        {/* Section 2: Complete Cheque Book (دفتر چک کامل — دریافتی + صادره کارفرما) */}
        {(activeSubTab === 'all' ||
          activeSubTab === 'cheque_book' ||
          activeSubTab === 'incoming_cheques' ||
          activeSubTab === 'outgoing_cheques') && (
          <ChequeBookSection
            initialScope={
              activeSubTab === 'incoming_cheques'
                ? 'receive'
                : activeSubTab === 'outgoing_cheques'
                ? 'payment'
                : 'all'
            }
            searchQuery={searchQuery}
            onOpenNewCheque={(type) => {
              setEditingCheque(undefined);
              setChequeModalType(type);
              setIsChequeModalOpen(true);
            }}
            onEditCheque={(chq) => {
              setEditingCheque(chq);
              setChequeModalType(chq.type);
              setIsChequeModalOpen(true);
            }}
            onChequeAction={(cheque, action) => setActiveChequeAction({ cheque, action })}
            onFeedback={showFeedback}
          />
        )}

        {/* Empty State (only for non-cheque tabs) */}
        {activeSubTab !== 'payment_approvals' &&
          activeSubTab !== 'cheque_book' &&
          activeSubTab !== 'incoming_cheques' &&
          activeSubTab !== 'outgoing_cheques' &&
          activeSubTab !== 'all' &&
          filteredApprovals.length === 0 &&
          filteredTransactions.length === 0 && (
            <div className="bg-white rounded-2xl p-8 border border-[#E5E5DF] text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#FEF3C7] text-[#B45309] mx-auto flex items-center justify-center">
                <Coins className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-[#171717] text-sm">هیچ رکورد مالی یافت نشد</h3>
              <p className="text-xs text-[#5C5C57] max-w-sm mx-auto">
                می‌توانید با استفاده از دکمه‌های بالای صفحه، فرم‌های دریافت وجه، درخواست پرداخت جهت تایید مدیریت یا انتقال داخلی را ثبت کنید.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsReceiptModalOpen(true)}
                  className="px-3.5 py-2 text-xs font-bold text-white bg-[#0F5C52] hover:bg-[#0B473F] rounded-xl transition"
                >
                  ثبت دریافت وجه
                </button>
                <button
                  type="button"
                  onClick={() => setIsPaymentModalOpen(true)}
                  className="px-3.5 py-2 text-xs font-bold text-white bg-[#B45309] hover:bg-[#92400E] rounded-xl transition"
                >
                  ثبت درخواست پرداخت
                </button>
              </div>
            </div>
          )}
      </div>

      {/* Modals */}
      {isReceiptModalOpen && (
        <ReceiptPaymentModal
          type="receipt"
          onClose={() => setIsReceiptModalOpen(false)}
        />
      )}

      {isPaymentModalOpen && (
        <ReceiptPaymentModal
          type="payment"
          onClose={() => setIsPaymentModalOpen(false)}
          onSubmittedForApproval={(reqNo) => {
            setActiveSubTab('payment_approvals');
            showFeedback(
              'success',
              `درخواست پرداخت #${reqNo} ثبت و به کارتابل تایید مدیریت ارسال شد (اعلان روی گوشی و کامپیوتر ارسال گردید).`
            );
          }}
        />
      )}

      {isTransferModalOpen && (
        <TransferModal onClose={() => setIsTransferModalOpen(false)} />
      )}

      {isChequeModalOpen && (
        <ChequeModal
          type={chequeModalType}
          chequeToEdit={editingCheque}
          onClose={() => {
            setIsChequeModalOpen(false);
            setEditingCheque(undefined);
          }}
          onSaved={(savedChq, isEdit) => {
            showFeedback(
              'success',
              isEdit
                ? `تغییرات چک شماره ${savedChq.chequeNumber} ذخیره شد.`
                : `چک ${savedChq.type === 'receive' ? 'دریافتی' : 'صادره کارفرما'} شماره ${savedChq.chequeNumber} در دفتر چک ثبت شد.`
            );
          }}
        />
      )}

      {activeChequeAction && (
        <ChequeActionModal
          cheque={activeChequeAction.cheque}
          action={activeChequeAction.action}
          onClose={() => setActiveChequeAction(null)}
          onCompleted={(msg) => showFeedback('success', msg)}
        />
      )}
    </div>
  );
};

