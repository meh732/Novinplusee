import React from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { calculateTrialBalance, calculateProfitAndLoss } from '../../utils/financialCalculations';
import { formatCurrency, toPersianDigits } from '../../utils/dateUtils';
import { CheckCircle2, AlertCircle, ShieldCheck } from 'lucide-react';

interface StatusBarProps {
  onOpenBackupManager?: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({ onOpenBackupManager }) => {
  const { chartOfAccounts, vouchers, invoices, expenses, products, settings, autoBackupSnapshots } =
    useAccounting();

  const trial = calculateTrialBalance(chartOfAccounts, vouchers);
  const pnl = calculateProfitAndLoss(invoices, expenses, products, vouchers, chartOfAccounts);

  return (
    <footer className="no-print bg-[#FBFBF9] border-t border-[#E5E5DF] text-[#5C5C57] px-3 py-1 text-[10.5px] flex items-center justify-between z-20 shrink-0 select-none">
      {/* Ledger Health */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          {trial.isBalanced ? (
            <span className="flex items-center gap-1 text-[#15803D] font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>تراز دفاتر صحیح است</span>
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[#B91C1C] font-semibold">
              <AlertCircle className="w-3.5 h-3.5" />
              <span>اختلاف در تراز دفاتر</span>
            </span>
          )}
        </div>

        <span className="text-[#D4D4CC]" aria-hidden="true">·</span>

        <div className="flex items-center gap-1.5">
          <span className="text-[#8A8A82]">سود خالص دوره:</span>
          <span
            className={`font-semibold tabular-nums ${
              pnl.netProfit >= 0 ? 'text-[#171717]' : 'text-[#B91C1C]'
            }`}
          >
            {formatCurrency(pnl.netProfit, settings.currency)}
          </span>
        </div>

        <span className="text-[#D4D4CC] hidden md:inline" aria-hidden="true">·</span>

        <div className="hidden md:flex items-center gap-1 text-[#8A8A82] tabular-nums">
          <span>{toPersianDigits(vouchers.length)} سند ثبت‌شده</span>
        </div>
      </div>

      {/* Quiet Backup Access */}
      <div className="flex items-center gap-3">
        {onOpenBackupManager && (
          <button
            type="button"
            onClick={onOpenBackupManager}
            className="flex items-center gap-1.5 text-[#5C5C57] hover:text-[#0F5C52] transition font-medium"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#0F5C52]" />
            <span>پشتیبان‌گیری ({toPersianDigits(autoBackupSnapshots.length)} نسخه)</span>
          </button>
        )}
      </div>
    </footer>
  );
};
