import React, { useState } from 'react';
import {
  Search,
  Plus,
  CheckCircle2,
  AlertCircle,
  X,
  FileCheck2,
  CreditCard,
} from 'lucide-react';
import { ChequeRecord } from '../../types/accounting';
import { ChequeBookSection } from './ChequeBookSection';
import { ChequeModal } from './ChequeModal';
import { ChequeActionModal, ChequeLifecycleAction } from './ChequeActionModal';

export const ChequeWorkbenchView: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [chequeModalType, setChequeModalType] = useState<'receive' | 'payment' | null>(null);
  const [editingCheque, setEditingCheque] = useState<ChequeRecord | null>(null);
  const [actionCheque, setActionCheque] = useState<{
    cheque: ChequeRecord;
    action: ChequeLifecycleAction;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  return (
    <div className="space-y-3 pb-4">
      {/* Compact Page Header & Search */}
      <div className="bg-white border border-[#E5E5DF] rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="text-sm sm:text-base font-bold text-[#171717]">
            عملیات و دفتر چک (حسابداری اسناد دریافتنی و پرداختنی)
          </h1>
          <p className="text-[11px] text-[#5C5C57] mt-0.5">
            ورود سریع لیستی شماره چک، تغییر وضعیت گروهی (خواباندن، وصول به بانک یا صندوق، برگشت خودکار به سرفصل اصلی) و رأس‌گیری دقیق
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative flex-1 sm:flex-none sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی شماره چک، صیاد، طرف‌حساب..."
              className="w-full pr-8 pl-2.5 py-1.5 bg-[#FBFBF9] border border-[#DCDBD4] focus:border-[#0F5C52] focus:bg-white rounded-lg text-xs focus:outline-none transition"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingCheque(null);
              setChequeModalType('receive');
            }}
            className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B473F] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>ثبت چک دریافتی</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingCheque(null);
              setChequeModalType('payment');
            }}
            className="px-3 py-1.5 bg-[#B45309] hover:bg-[#92400E] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition"
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>ثبت چک صادره</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Toast */}
      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0F5C52]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="leading-relaxed">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Holoo-Style Cheque Workbench & Ledger */}
      <ChequeBookSection
        initialScope="all"
        searchQuery={searchQuery}
        onOpenNewCheque={(type) => {
          setEditingCheque(null);
          setChequeModalType(type);
        }}
        onEditCheque={(chq) => {
          setEditingCheque(chq);
          setChequeModalType(chq.type);
        }}
        onChequeAction={(cheque, action) => setActionCheque({ cheque, action })}
        onFeedback={showFeedback}
      />

      {/* Create / Edit Cheque Modal */}
      {chequeModalType && (
        <ChequeModal
          type={chequeModalType}
          chequeToEdit={editingCheque}
          onClose={() => {
            setChequeModalType(null);
            setEditingCheque(null);
          }}
        />
      )}

      {/* Single Cheque Lifecycle Action Modal */}
      {actionCheque && (
        <ChequeActionModal
          cheque={actionCheque.cheque}
          action={actionCheque.action}
          onClose={() => setActionCheque(null)}
          onCompleted={(msg) => showFeedback('success', msg)}
        />
      )}
    </div>
  );
};
