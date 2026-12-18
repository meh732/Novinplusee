import React from 'react';
import { WifiOff, Smartphone, Share, PlusSquare, X, BellRing, CheckCircle2 } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      dir="rtl"
      className="no-print bg-[#FEF3C7] text-[#92400E] px-3 py-1.5 text-[11px] font-medium flex items-center justify-center gap-2 border-b border-[#FDE68A] z-40 shrink-0"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>حالت آفلاین فعال است — اطلاعات در دستگاه ذخیره و پس از اتصال همگام‌سازی می‌شوند.</span>
    </div>
  );
};

interface PWAInstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  isIOS: boolean;
  hasNativePrompt: boolean;
  onTriggerNativeInstall: () => Promise<boolean>;
}

export const PWAInstallGuideModal: React.FC<PWAInstallGuideModalProps> = ({
  isOpen,
  onClose,
  isIOS,
  hasNativePrompt,
  onTriggerNativeInstall,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-neutral-950/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-[#E5E5DF] w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden pb-safe">
        <div className="px-4 py-3 border-b border-[#E5E5DF] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-[#171717] truncate">نصب اپلیکیشن حسابداری مَه</h3>
              <p className="text-[11px] text-[#5C5C57] truncate">
                دسترسی مستقیم روی صفحه اصلی با نوتیفیکیشن کارتابل
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] rounded-lg shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs text-[#3F3F3B] overflow-y-auto overscroll-contain flex-1 min-h-0">
          {hasNativePrompt ? (
            <div className="space-y-3">
              <p className="text-[#262624] leading-relaxed">
                مرورگر شما آماده نصب مستقیم نسخه اپلیکیشن روی صفحه اصلی دستگاه است.
              </p>
              <button
                type="button"
                onClick={async () => {
                  const ok = await onTriggerNativeInstall();
                  if (ok) onClose();
                }}
                className="w-full py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>نصب فوری اپلیکیشن</span>
              </button>
            </div>
          ) : isIOS ? (
            <div className="space-y-3">
              <p className="text-[#262624] leading-relaxed">
                برای نصب روی آیفون و آیپد در مرورگر Safari مراحل زیر را انجام دهید:
              </p>
              <ol className="divide-y divide-[#EFEFEA] border border-[#E5E5DF] rounded-xl overflow-hidden">
                <li className="flex items-start gap-3 p-3 bg-white">
                  <span className="font-bold text-[#0F5C52] tabular-nums">۱.</span>
                  <div className="leading-relaxed">
                    در نوار پایین سافاری روی دکمه{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-[#171717]">
                      <Share className="w-3.5 h-3.5 text-[#0F5C52]" /> Share
                    </span>{' '}
                    بزنید.
                  </div>
                </li>
                <li className="flex items-start gap-3 p-3 bg-white">
                  <span className="font-bold text-[#0F5C52] tabular-nums">۲.</span>
                  <div className="leading-relaxed">
                    گزینه{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-[#171717]">
                      <PlusSquare className="w-3.5 h-3.5 text-[#0F5C52]" /> Add to Home Screen
                    </span>{' '}
                    را انتخاب کنید.
                  </div>
                </li>
                <li className="flex items-start gap-3 p-3 bg-white">
                  <span className="font-bold text-[#0F5C52] tabular-nums">۳.</span>
                  <div className="leading-relaxed">
                    روی <strong>Add</strong> بزنید تا برنامه روی گوشی نصب شود.
                  </div>
                </li>
              </ol>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-3.5 bg-[#F7F7F5] rounded-xl leading-relaxed space-y-1">
                <div className="font-semibold text-[#171717]">نصب در اندروید و کامپیوتر (Chrome / Edge):</div>
                <p className="text-[#5C5C57]">
                  از منوی بالای مرورگر گزینه <strong>«نصب برنامه / Install app»</strong> یا{' '}
                  <strong>«Add to Home screen»</strong> را انتخاب کنید.
                </p>
              </div>
              <div className="flex items-start gap-2.5 text-[11px] text-[#5C5C57]">
                <BellRing className="w-4 h-4 text-[#0F5C52] shrink-0 mt-0.5" />
                <span>
                  پس از نصب، اعلان کارتابل پرداخت و بیجک انبار مستقیماً روی گوشی و دسکتاپ نمایش داده می‌شود.
                </span>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-3 border-t border-[#EFEFEA]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-[#F2F2EE] hover:bg-[#E5E5DF] text-[#171717] rounded-xl font-medium transition"
            >
              متوجه شدم
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
