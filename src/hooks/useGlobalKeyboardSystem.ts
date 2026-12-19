import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { NavTab } from '../components/layout/Sidebar';
import { navTabToSectionKey } from '../components/layout/Sidebar';
import {
  NUMPAD_NAV_MAP,
  applyAccountingThousandsShortcut,
  extractDigitFromCode,
  findTopmostModal,
  focusFirstInputInContainer,
  focusNextFormField,
  isNumericAccountingInput,
  isThousandShortcutEligible,
  normalizeToEnglishDigits,
  setNativeInputValue,
  triggerTopmostAddRow,
  triggerTopmostClose,
  triggerTopmostPrint,
  triggerTopmostSave,
} from '../utils/keyboardEngine';

interface UseGlobalKeyboardSystemOptions {
  enabled: boolean;
  canAccessSection: (sectionKey: ReturnType<typeof navTabToSectionKey>) => boolean;
  canCreate: boolean;
  onNavigate: (tab: NavTab) => void;
  onGoBackMenu?: () => void;
  onGoForwardMenu?: () => void;
  onStepMenu?: (delta: -1 | 1) => void;
  onOpenInvoice: () => void;
  onOpenVoucher: () => void;
  onOpenReceipt: () => void;
  onOpenPayment: () => void;
  onOpenExpense: () => void;
  isShortcutsOpen: boolean;
  setIsShortcutsOpen: Dispatch<SetStateAction<boolean>>;
  isCalculatorOpen: boolean;
  setIsCalculatorOpen: Dispatch<SetStateAction<boolean>>;
  onFocusCalculator?: () => void;
  isCommandPaletteOpen: boolean;
  setIsCommandPaletteOpen: Dispatch<SetStateAction<boolean>>;
}

export function useGlobalKeyboardSystem(options: UseGlobalKeyboardSystemOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Tracks the last focused editable accounting input so the Numpad Calculator can insert directly into it
  const lastFocusedInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!options.enabled) return;

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
      if (target.readOnly || target.disabled) return;
      // Do not overwrite target when user interacts inside calculator or command palette
      if (target.closest('[data-kb-utility="true"]')) return;
      lastFocusedInputRef.current = target;
    };

    // Prevent accidental scroll wheel mutations on <input type="number">
    const handleWheel = (e: WheelEvent) => {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && active.type === 'number' && e.target === active) {
        active.blur();
      }
    };

    // Capture phase: handle layout-independent global shortcuts and Persian/Numpad numeric entry
    const handleKeyDownCapture = (e: KeyboardEvent) => {
      const opts = optionsRef.current;
      if (!opts.enabled) return;

      const target = e.target as HTMLElement | null;
      const inUtilityModal = Boolean(target?.closest('[data-kb-utility="true"]'));

      // 1. Escape: close Command Palette or Shortcuts modal first;
      // only close floating Calculator on Escape if focus is inside the calculator itself!
      if (e.code === 'Escape' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (opts.isCommandPaletteOpen) {
          e.preventDefault();
          e.stopPropagation();
          opts.setIsCommandPaletteOpen(false);
          return;
        }
        if (opts.isShortcutsOpen) {
          e.preventDefault();
          e.stopPropagation();
          opts.setIsShortcutsOpen(false);
          return;
        }
        if (opts.isCalculatorOpen && target?.closest('[data-kb-calculator="true"]')) {
          e.preventDefault();
          e.stopPropagation();
          opts.setIsCalculatorOpen(false);
          return;
        }
        // Let native component Escape handlers run first; bubble listener handles closing generic modals
        return;
      }

      const scheduleModalAutofocus = () => {
        window.setTimeout(() => {
          const modal = findTopmostModal();
          if (!modal) return;
          if (document.activeElement && modal.contains(document.activeElement)) return;
          focusFirstInputInContainer(modal);
        }, 70);
      };

      // 2. Function Keys (work even when focused inside inputs, layout-independent)
      if (!e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        switch (e.code) {
          case 'F1': {
            e.preventDefault();
            e.stopPropagation();
            opts.setIsShortcutsOpen((prev) => !prev);
            return;
          }
          case 'F2': {
            if (opts.canCreate) {
              e.preventDefault();
              e.stopPropagation();
              opts.onOpenInvoice();
              scheduleModalAutofocus();
            }
            return;
          }
          case 'F3': {
            if (opts.canCreate) {
              e.preventDefault();
              e.stopPropagation();
              opts.onOpenVoucher();
              scheduleModalAutofocus();
            }
            return;
          }
          case 'F4': {
            if (opts.canCreate) {
              e.preventDefault();
              e.stopPropagation();
              opts.onOpenReceipt();
              scheduleModalAutofocus();
            }
            return;
          }
          // Intentionally never override F5 (browser refresh)
          case 'F6': {
            if (opts.canCreate) {
              e.preventDefault();
              e.stopPropagation();
              opts.onOpenPayment();
              scheduleModalAutofocus();
            }
            return;
          }
          case 'F7': {
            if (opts.canCreate) {
              e.preventDefault();
              e.stopPropagation();
              opts.onOpenExpense();
              scheduleModalAutofocus();
            }
            return;
          }
          case 'F8': {
            e.preventDefault();
            e.stopPropagation();
            opts.setIsCommandPaletteOpen((prev) => !prev);
            return;
          }
          case 'F9': {
            if (!inUtilityModal) {
              const saved = triggerTopmostSave(document.activeElement);
              if (saved) {
                e.preventDefault();
                e.stopPropagation();
              }
            }
            return;
          }
          case 'F10': {
            if (!inUtilityModal) {
              const printed = triggerTopmostPrint();
              if (printed) {
                e.preventDefault();
                e.stopPropagation();
              }
            }
            return;
          }
          default:
            break;
        }
      }

      // 3. Ctrl / Cmd + K (Command Palette), Ctrl + S (Save), Ctrl + Enter (Submit Form)
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.code === 'KeyK') {
          e.preventDefault();
          e.stopPropagation();
          opts.setIsCommandPaletteOpen((prev) => !prev);
          return;
        }
        if (e.code === 'KeyS') {
          if (!inUtilityModal) {
            const saved = triggerTopmostSave(document.activeElement);
            if (saved) {
              e.preventDefault();
              e.stopPropagation();
            }
          }
          return;
        }
        if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !inUtilityModal) {
          const saved = triggerTopmostSave(document.activeElement);
          if (saved) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
      }

      // 4. Alt + Numpad / Alt + Digit / Alt + Arrows Ergonomic Accounting Navigation & Tools
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        // Alt + ArrowRight => Back to previous visited menu (RTL back)
        if (e.code === 'ArrowRight' && opts.onGoBackMenu) {
          e.preventDefault();
          e.stopPropagation();
          opts.onGoBackMenu();
          return;
        }
        // Alt + ArrowLeft => Forward to next visited menu (RTL forward)
        if (e.code === 'ArrowLeft' && opts.onGoForwardMenu) {
          e.preventDefault();
          e.stopPropagation();
          opts.onGoForwardMenu();
          return;
        }
        // Alt + ArrowUp / Alt + PageUp => Previous menu in sidebar order
        if ((e.code === 'ArrowUp' || e.code === 'PageUp') && opts.onStepMenu) {
          e.preventDefault();
          e.stopPropagation();
          opts.onStepMenu(-1);
          return;
        }
        // Alt + ArrowDown / Alt + PageDown => Next menu in sidebar order
        if ((e.code === 'ArrowDown' || e.code === 'PageDown') && opts.onStepMenu) {
          e.preventDefault();
          e.stopPropagation();
          opts.onStepMenu(1);
          return;
        }
        // Alt + Numpad * => Open, Focus (if passive), or Close Floating Accounting Calculator
        if (e.code === 'NumpadMultiply') {
          e.preventDefault();
          e.stopPropagation();
          if (!opts.isCalculatorOpen) {
            opts.setIsCalculatorOpen(true);
          } else if (!target?.closest('[data-kb-calculator="true"]') && opts.onFocusCalculator) {
            opts.onFocusCalculator();
          } else {
            opts.setIsCalculatorOpen(false);
          }
          return;
        }
        // Alt + Numpad / => Toggle Quick Command Palette
        if (e.code === 'NumpadDivide') {
          e.preventDefault();
          e.stopPropagation();
          opts.setIsCommandPaletteOpen((prev) => !prev);
          return;
        }
        // Alt + Numpad + => Add new line row in Invoice/Voucher modal, else open Quick Create
        if (e.code === 'NumpadAdd') {
          e.preventDefault();
          e.stopPropagation();
          if (!triggerTopmostAddRow()) {
            const quickBtn = document.getElementById('btn-quick-create');
            quickBtn?.click();
          }
          return;
        }
        // Alt + Numpad - => Close topmost modal or navigate back to dashboard
        if (e.code === 'NumpadSubtract') {
          e.preventDefault();
          e.stopPropagation();
          if (opts.isCommandPaletteOpen) {
            opts.setIsCommandPaletteOpen(false);
          } else if (opts.isCalculatorOpen) {
            opts.setIsCalculatorOpen(false);
          } else if (opts.isShortcutsOpen) {
            opts.setIsShortcutsOpen(false);
          } else if (!triggerTopmostClose()) {
            if (opts.canAccessSection(navTabToSectionKey('dashboard'))) {
              opts.onNavigate('dashboard');
            }
          }
          return;
        }
        // Alt + 0..9 or Alt + Numpad0..Numpad9 => Jump directly to primary sections
        const digit = extractDigitFromCode(e.code);
        if (digit !== null && NUMPAD_NAV_MAP[digit]) {
          const dest = NUMPAD_NAV_MAP[digit].tab;
          if (opts.canAccessSection(navTabToSectionKey(dest))) {
            e.preventDefault();
            e.stopPropagation();
            opts.onNavigate(dest);
          }
          return;
        }
      }

      // 5. Right-Hand Numpad & Persian Keyboard Enhancements inside Numeric Accounting Inputs
      if (
        !inUtilityModal &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        target instanceof HTMLInputElement &&
        isNumericAccountingInput(target)
      ) {
        // 5a. Numpad '+' => Iranian accounting rapid '000' (thousand multiplier)
        if (e.code === 'NumpadAdd' && isThousandShortcutEligible(target)) {
          const applied = applyAccountingThousandsShortcut(target, 'add000');
          if (applied) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
        }

        // 5b. Numpad '-' => Undo trailing '000' if eligible & ends with 000
        if (e.code === 'NumpadSubtract' && isThousandShortcutEligible(target)) {
          const applied = applyAccountingThousandsShortcut(target, 'remove000');
          if (applied) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
        }

        // 5c. Numpad '.' (NumpadDecimal) under Windows Persian layout (which sends '/' or '٫')
        if (e.code === 'NumpadDecimal' && target.type === 'number') {
          const current = target.value || '';
          const stepAttr = target.step || '';
          const allowsDecimal = stepAttr === 'any' || stepAttr.includes('.') || stepAttr === '';
          if (allowsDecimal && !current.includes('.')) {
            // Only intercept when OS sends non-dot character (like Persian '٫' or '/')
            if (e.key !== '.') {
              e.preventDefault();
              const nextVal = current === '' ? '0.' : `${current}.`;
              setNativeInputValue(target, nextVal);
              return;
            }
          }
        }

        // 5d. Persian / Arabic digits on <input type="number"> (browsers normally reject ۰-۹ on type="number")
        if (target.type === 'number' && /^[۰-۹٠-٩]$/.test(e.key)) {
          e.preventDefault();
          const enDigit = normalizeToEnglishDigits(e.key);
          const current = target.value || '';
          // If the whole field was selected via auto-select on focus, overwrite cleanly
          const selectionStr = window.getSelection?.()?.toString() || '';
          const nextVal =
            selectionStr && selectionStr === current
              ? enDigit
              : current === '0'
              ? enDigit
              : `${current}${enDigit}`;
          setNativeInputValue(target, nextVal);
          return;
        }
      }
    };

    // Bubble phase: runs AFTER component-level onKeyDown handlers (so InvoiceModal, VoucherModal, ChequeBookSection take precedence when they call e.preventDefault())
    const handleKeyDownBubble = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const opts = optionsRef.current;
      if (!opts.enabled) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-kb-utility="true"]')) return;

      // Escape fallback for any open modal/drawer/popover that didn't bind its own Escape listener
      if (e.code === 'Escape' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (triggerTopmostClose()) {
          e.preventDefault();
        }
        return;
      }

      // Table row keyboard navigation (ArrowUp / ArrowDown on focusable tbody rows)
      if ((e.code === 'ArrowDown' || e.code === 'ArrowUp') && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (target.tagName === 'TR' && target.parentElement?.tagName === 'TBODY') {
          const sibling =
            e.code === 'ArrowDown'
              ? (target.nextElementSibling as HTMLElement | null)
              : (target.previousElementSibling as HTMLElement | null);
          if (sibling && sibling.tagName === 'TR' && sibling.tabIndex >= 0) {
            e.preventDefault();
            sibling.focus();
            return;
          }
        }
      }

      // Standard Accounting Form Navigation: Enter / NumpadEnter moves to next field (Shift+Enter -> previous)
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (target.dataset.kbEnter === 'native') return;
        if (target.id === 'global-search-input') return;
        if (target.getAttribute('role') === 'combobox') return;

        const isInputOrSelect =
          (target instanceof HTMLInputElement &&
            target.type !== 'submit' &&
            target.type !== 'button' &&
            target.type !== 'reset' &&
            target.type !== 'search' &&
            target.type !== 'file') ||
          target instanceof HTMLSelectElement;

        if (isInputOrSelect) {
          // Only advance inside a form, modal, or main workspace (never hijack login submit or search bars)
          const insideFormOrModal = Boolean(
            target.closest('form') ||
              target.closest('[data-kb-modal="true"]') ||
              target.closest('div.fixed.inset-0') ||
              target.closest('main')
          );
          if (insideFormOrModal) {
            const moved = focusNextFormField(target, e.shiftKey);
            if (moved) {
              e.preventDefault();
            }
          }
        }
      }
    };

    document.addEventListener('focusin', handleFocusIn, true);
    window.addEventListener('wheel', handleWheel, { passive: true });
    window.addEventListener('keydown', handleKeyDownCapture, true);
    window.addEventListener('keydown', handleKeyDownBubble, false);

    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDownCapture, true);
      window.removeEventListener('keydown', handleKeyDownBubble, false);
    };
  }, [options.enabled]);

  return { lastFocusedInputRef };
}
