import React from 'react';
import { Keyboard, X, Calculator, Navigation, Zap, FormInput } from 'lucide-react';
import { KEYBOARD_SHORTCUTS, NUMPAD_NAV_MAP } from '../../utils/keyboardEngine';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenCalculator: () => void;
}

const KeyCap: React.FC<{ label: string }> = ({ label }) => (
  <kbd
    dir="ltr"
    className="inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 text-[10.5px] font-mono font-semibold bg-[#F7F7F5] text-[#171717] border border-[#D4D4CC] border-b-2 rounded-md shadow-2xs whitespace-nowrap"
  >
    {label}
  </kbd>
);

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose,
  onOpenCalculator,
}) => {
  if (!isOpen) return null;

  const numpadItems = KEYBOARD_SHORTCUTS.filter((s) => s.category === 'numpad');
  const actionItems = KEYBOARD_SHORTCUTS.filter((s) => s.category === 'actions');
  const formItems = KEYBOARD_SHORTCUTS.filter((s) => s.category === 'forms');

  const navOrder = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

  return (
    <div
      data-kb-utility="true"
      data-kb-modal="true"
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-neutral-950/45 backdrop-blur-[2px]"
    >
      <div onClick={onClose} className="absolute inset-0" />

      <div
        dir="rtl"
        className="relative z-10 w-full max-w-3xl bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[#D8D8D0] max-h-[90dvh] flex flex-col overflow-hidden pb-safe sm:pb-0"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#E5E5DF] bg-[#FBFBF9] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
              <Keyboard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#171717]">
                راهنمای کامل کار با کیبورد و بخش اعداد (Numpad)
              </h2>
              <p className="text-[11px] text-[#6B6B63]">
                تمام میانبرها با کیبورد فارسی و انگلیسی به‌صورت یکسان کار می‌کنند
              </p>
            </div>
          </div>

          <button
            type="button"
            data-kb-close="true"
            onClick={onClose}
            aria-label="بستن راهنما"
            className="p-2 rounded-lg text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-5">
          {/* Highlighted Section 1: Right-Hand Numpad */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F5C52]">
                <Calculator className="w-4 h-4" />
                <span>بخش سمت راست اعداد کیبورد (Numpad استاندارد حسابداری)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCalculator();
                }}
                className="px-2.5 py-1 rounded-lg bg-[#ECF5F3] hover:bg-[#D8EDE8] text-[#0F5C52] text-[11px] font-semibold transition"
              >
                باز کردن ماشین‌حساب (Alt+*)
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {numpadItems.map((item) => (
                <div
                  key={item.label}
                  className="p-2.5 rounded-xl border border-[#E5E5DF] bg-[#FCFCFA] flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#171717]">{item.label}</div>
                    <div className="text-[11px] text-[#6B6B63] mt-0.5 leading-relaxed">
                      {item.description}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    {item.keys.map((k) => (
                      <KeyCap key={k} label={k} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Visual Alt + Numpad 0-9 Map */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#171717]">
              <Navigation className="w-4 h-4 text-[#0F5C52]" />
              <span>نقشه پرش سریع بین بخش‌ها با Alt + اعداد سمت راست (۰ تا ۹)</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {navOrder.map((digit) => {
                const entry = NUMPAD_NAV_MAP[digit];
                return (
                  <div
                    key={digit}
                    className="px-2.5 py-2 rounded-xl border border-[#E5E5DF] bg-white flex items-center justify-between gap-2"
                  >
                    <span className="text-[11.5px] font-semibold text-[#262624] truncate">
                      {entry.label}
                    </span>
                    <KeyCap label={`Alt+${digit}`} />
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 2 & 3 Side by Side */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#171717]">
                <Zap className="w-4 h-4 text-[#0F5C52]" />
                <span>کلیدهای عملیات سریع (F1 تا F10)</span>
              </div>
              <div className="divide-y divide-[#EFEFEA] border border-[#E5E5DF] rounded-xl overflow-hidden bg-white">
                {actionItems.map((item) => (
                  <div
                    key={item.label}
                    className="px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#171717]">{item.label}</div>
                      <div className="text-[10.5px] text-[#7A7A72] truncate">{item.description}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k) => (
                        <KeyCap key={k} label={k} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#171717]">
                <FormInput className="w-4 h-4 text-[#0F5C52]" />
                <span>حرکت سریع داخل فرم‌ها و کادرهای عددی</span>
              </div>
              <div className="divide-y divide-[#EFEFEA] border border-[#E5E5DF] rounded-xl overflow-hidden bg-white">
                {formItems.map((item) => (
                  <div
                    key={item.label}
                    className="px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#171717]">{item.label}</div>
                      <div className="text-[10.5px] text-[#7A7A72] leading-relaxed">
                        {item.description}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k) => (
                        <KeyCap key={k} label={k} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#FBFBF9] border-t border-[#E5E5DF] flex items-center justify-between shrink-0 text-xs">
          <span className="text-[11px] text-[#6B6B63]">
            نکته: برای فعال بودن کلیدهای اعداد سمت راست کیبورد، چراغ <strong dir="ltr">Num Lock</strong> را روشن نگه دارید.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-[#0F5C52] hover:bg-[#0B463E] text-white font-semibold transition shrink-0"
          >
            متوجه شدم (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
