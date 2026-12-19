import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Calculator, X, Delete, Copy, Check, CornerDownLeft, RotateCcw, GripHorizontal } from 'lucide-react';
import {
  evaluateSafeArithmetic,
  normalizeToEnglishDigits,
  setNativeInputValue,
} from '../../utils/keyboardEngine';
import { toPersianDigits } from '../../utils/dateUtils';

interface NumpadCalculatorModalProps {
  isOpen: boolean;
  focusSignal?: number;
  onClose: () => void;
  targetInputRef: React.MutableRefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  currency?: string;
}

interface CalcHistoryEntry {
  expr: string;
  result: number;
}

function formatNumberForDisplay(num: number): string {
  if (!Number.isFinite(num)) return 'خطا';
  const rounded = Math.round(num * 10000) / 10000;
  return toPersianDigits(rounded.toLocaleString('en-US', { maximumFractionDigits: 4 }));
}

function formatExprForDisplay(expr: string): string {
  if (!expr) return '۰';
  return toPersianDigits(
    expr.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/\+/g, ' + ').replace(/-/g, ' − ')
  );
}

export const NumpadCalculatorModal: React.FC<NumpadCalculatorModalProps> = ({
  isOpen,
  focusSignal = 0,
  onClose,
  targetInputRef,
  currency = 'تومان',
}) => {
  const [expression, setExpression] = useState<string>('');
  const [result, setResult] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<CalcHistoryEntry[]>([]);
  const [copied, setCopied] = useState(false);

  // Explicit click-to-focus state: keyboard & Numpad ONLY control the calculator when active!
  // Clicking anywhere in a voucher/invoice immediately releases keyboard capture while keeping calculator visible.
  const [isCalcActive, setIsCalcActive] = useState(false);

  // Optional desktop drag offset so accountant can place calculator anywhere over forms
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStateRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const livePreview = expression ? evaluateSafeArithmetic(expression) : null;
  const activeValue = result !== null ? result : livePreview;

  const canInsertIntoTarget = Boolean(
    targetInputRef.current &&
      document.body.contains(targetInputRef.current) &&
      !targetInputRef.current.disabled &&
      !targetInputRef.current.readOnly
  );

  const activateCalculator = useCallback(() => {
    setIsCalcActive(true);
    containerRef.current?.focus();
  }, []);

  // Auto-activate when opened or when Alt+Numpad* requests focus
  useEffect(() => {
    if (!isOpen) {
      setIsCalcActive(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIsCalcActive(true);
      containerRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [isOpen, focusSignal]);

  // Deactivate immediately whenever user clicks or focuses outside the calculator!
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDownOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setIsCalcActive(false);
      }
    };

    const handleFocusInOutside = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setIsCalcActive(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDownOutside, true);
    document.addEventListener('touchstart', handlePointerDownOutside, true);
    document.addEventListener('focusin', handleFocusInOutside, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside, true);
      document.removeEventListener('touchstart', handlePointerDownOutside, true);
      document.removeEventListener('focusin', handleFocusInOutside, true);
    };
  }, [isOpen]);

  // Desktop drag handler on header
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragStateRef.current) return;
      const dx = e.clientX - dragStateRef.current.startX;
      const dy = e.clientY - dragStateRef.current.startY;
      setDragOffset({
        x: dragStateRef.current.origX + dx,
        y: dragStateRef.current.origY + dy,
      });
    };
    const handleMouseUp = () => {
      dragStateRef.current = null;
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const handleClear = useCallback(() => {
    setExpression('');
    setResult(null);
    setErrorMsg(null);
  }, []);

  const handleBackspace = useCallback(() => {
    setErrorMsg(null);
    setResult(null);
    setExpression((prev) => prev.slice(0, -1));
  }, []);

  const appendToken = useCallback(
    (token: string) => {
      setErrorMsg(null);
      const isOperator = ['+', '-', '*', '/'].includes(token);

      setExpression((prev) => {
        if (result !== null) {
          setResult(null);
          if (isOperator) {
            return `${result}${token}`;
          }
          return token === '.' ? '0.' : token === '000' ? '0' : token;
        }

        if (isOperator) {
          if (!prev) {
            return token === '-' ? '-' : '';
          }
          if (/[+\-*/]$/.test(prev)) {
            return `${prev.slice(0, -1)}${token}`;
          }
          return `${prev}${token}`;
        }

        if (token === '.') {
          const lastSegment = prev.split(/[+\-*/]/).pop() || '';
          if (lastSegment.includes('.')) return prev;
          return lastSegment === '' ? `${prev}0.` : `${prev}.`;
        }

        if (token === '000') {
          if (!prev || /[+\-*/]$/.test(prev)) return prev;
          return `${prev}000`;
        }

        return `${prev}${token}`;
      });
    },
    [result]
  );

  const handleEvaluate = useCallback(() => {
    if (!expression) return;
    const cleaned = expression.replace(/[+\-*/.]+$/, '');
    const evaluated = evaluateSafeArithmetic(cleaned);
    if (evaluated === null) {
      setErrorMsg('عبارت نامعتبر است');
      return;
    }
    setResult(evaluated);
    setErrorMsg(null);
    setHistory((prev) => [{ expr: cleaned, result: evaluated }, ...prev].slice(0, 5));
  }, [expression]);

  const handleInsertIntoActiveInput = useCallback(() => {
    const val = activeValue;
    if (val === null || !Number.isFinite(val)) return;

    const target = targetInputRef.current;
    if (target && document.body.contains(target) && !target.disabled && !target.readOnly) {
      const numericString = String(Math.round(val * 10000) / 10000);
      setNativeInputValue(target, numericString);
      setIsCalcActive(false);
      target.focus();
      // On small screens close so it doesn't cover the form; on desktop keep passively open for next calc
      if (window.innerWidth < 640) {
        onClose();
      }
    } else {
      navigator.clipboard?.writeText(String(Math.round(val * 10000) / 10000)).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }, [activeValue, targetInputRef, onClose]);

  const handleCopy = useCallback(() => {
    if (activeValue === null) return;
    navigator.clipboard?.writeText(String(Math.round(activeValue * 10000) / 10000)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [activeValue]);

  // Keyboard & Numpad capture ONLY when Calculator is actively focused!
  useEffect(() => {
    if (!isOpen || !isCalcActive) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey) return;

      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      // Shift+Enter or Ctrl+Enter inserts result directly into the last focused accounting field
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && (e.shiftKey || e.ctrlKey)) {
        e.preventDefault();
        e.stopPropagation();
        handleInsertIntoActiveInput();
        return;
      }

      if (e.ctrlKey) return;

      if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === '=') {
        e.preventDefault();
        e.stopPropagation();
        handleEvaluate();
        return;
      }

      if (e.code === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        handleBackspace();
        return;
      }

      if (e.code === 'Delete' || e.code === 'KeyC') {
        e.preventDefault();
        e.stopPropagation();
        handleClear();
        return;
      }

      if (e.code === 'NumpadAdd' || e.key === '+') {
        e.preventDefault();
        e.stopPropagation();
        appendToken('+');
        return;
      }
      if (e.code === 'NumpadSubtract' || e.key === '-') {
        e.preventDefault();
        e.stopPropagation();
        appendToken('-');
        return;
      }
      if (e.code === 'NumpadMultiply' || e.key === '*') {
        e.preventDefault();
        e.stopPropagation();
        appendToken('*');
        return;
      }
      if (e.code === 'NumpadDivide' || e.key === '/') {
        e.preventDefault();
        e.stopPropagation();
        appendToken('/');
        return;
      }
      if (e.code === 'NumpadDecimal' || e.key === '.' || e.key === '٫') {
        e.preventDefault();
        e.stopPropagation();
        appendToken('.');
        return;
      }

      const normalizedKey = normalizeToEnglishDigits(e.key);
      if (/^[0-9]$/.test(normalizedKey)) {
        e.preventDefault();
        e.stopPropagation();
        appendToken(normalizedKey);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    isOpen,
    isCalcActive,
    onClose,
    appendToken,
    handleBackspace,
    handleClear,
    handleEvaluate,
    handleInsertIntoActiveInput,
  ]);

  if (!isOpen) return null;

  const btnBase =
    'min-h-[44px] rounded-xl font-bold text-sm transition active:scale-95 flex items-center justify-center select-none';

  return (
    <div
      data-kb-utility="true"
      data-kb-calculator="true"
      className="fixed inset-0 sm:inset-auto sm:bottom-10 sm:left-4 z-[70] flex items-end sm:block bg-neutral-950/35 sm:bg-transparent backdrop-blur-[1px] sm:backdrop-blur-none sm:pointer-events-none"
    >
      {/* Mobile backdrop tap-to-close */}
      <div onClick={onClose} className="sm:hidden absolute inset-0" />

      <div
        ref={containerRef}
        tabIndex={0}
        dir="rtl"
        onMouseDown={activateCalculator}
        onFocus={() => setIsCalcActive(true)}
        style={
          dragOffset.x !== 0 || dragOffset.y !== 0
            ? { transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)` }
            : undefined
        }
        className={`relative z-10 w-full sm:w-[320px] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden pb-safe sm:pb-0 outline-none pointer-events-auto transition-[border-color,box-shadow,opacity] ${
          isCalcActive
            ? 'border-2 border-[#0F5C52] ring-4 ring-[#0F5C52]/15 opacity-100'
            : 'border border-[#D8D8D0] opacity-92 hover:opacity-100'
        }`}
      >
        {/* Header (Draggable on Desktop) */}
        <div
          onMouseDown={(e) => {
            activateCalculator();
            if (window.innerWidth >= 640 && !(e.target as HTMLElement).closest('button')) {
              dragStateRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origX: dragOffset.x,
                origY: dragOffset.y,
              };
            }
          }}
          className={`px-3.5 py-2.5 text-white flex items-center justify-between transition-colors sm:cursor-move select-none ${
            isCalcActive ? 'bg-[#0F5C52]' : 'bg-[#3A3A36]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Calculator className="w-4 h-4 text-[#99F6E4] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold leading-tight flex items-center gap-1.5">
                <span>ماشین‌حساب</span>
                <span
                  className={`text-[9.5px] px-1.5 py-0.5 rounded font-medium ${
                    isCalcActive
                      ? 'bg-white/20 text-white'
                      : 'bg-black/25 text-neutral-300'
                  }`}
                >
                  {isCalcActive ? 'کیبورد فعال' : 'کلیک برای تایپ'}
                </span>
              </div>
              <div className="text-[10px] text-white/75 hidden sm:block truncate">
                {isCalcActive
                  ? 'با کلیک روی فرم سند، کیبورد آزاد می‌شود'
                  : 'الان کیبورد روی فرم فعال است (قابل جابه‌جایی)'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <GripHorizontal className="w-3.5 h-3.5 text-white/50 hidden sm:block" />
            <button
              type="button"
              data-kb-close="true"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="بستن ماشین‌حساب"
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Display Screen */}
        <div className="px-4 py-3 bg-[#F7F7F5] border-b border-[#E5E5DF] space-y-1">
          <div
            dir="ltr"
            className="text-left text-xs text-[#6B6B63] font-mono min-h-[18px] truncate tabular-nums"
          >
            {formatExprForDisplay(expression)}
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[10px] text-[#8A8A82] shrink-0">{currency}</span>
            <div
              dir="ltr"
              className={`text-left text-2xl font-extrabold tabular-nums truncate ${
                errorMsg ? 'text-[#B91C1C] text-sm' : 'text-[#171717]'
              }`}
            >
              {errorMsg
                ? errorMsg
                : activeValue !== null
                ? formatNumberForDisplay(activeValue)
                : '۰'}
            </div>
          </div>
        </div>

        {/* Mini Tape History */}
        {history.length > 0 && (
          <div className="px-3 py-1.5 bg-white border-b border-[#EFEFEA] flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <RotateCcw className="w-3 h-3 text-[#8A8A82] shrink-0" />
            {history.map((item, idx) => (
              <button
                key={`${item.expr}-${idx}`}
                type="button"
                onClick={() => {
                  setExpression(String(item.result));
                  setResult(null);
                  setErrorMsg(null);
                }}
                className="px-2 py-0.5 rounded-md bg-[#F4F4F0] hover:bg-[#ECF5F3] text-[10.5px] text-[#3F3F3B] hover:text-[#0F5C52] tabular-nums whitespace-nowrap shrink-0 transition"
                title={`${item.expr} = ${item.result}`}
              >
                {formatNumberForDisplay(item.result)}
              </button>
            ))}
          </div>
        )}

        {/* Keypad Grid (Standard Numpad Layout) */}
        <div dir="ltr" className="p-3 grid grid-cols-4 gap-1.5 bg-white">
          <button
            type="button"
            onClick={handleClear}
            className={`${btnBase} bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C]`}
          >
            C
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="پاک کردن آخرین رقم"
            className={`${btnBase} bg-[#F4F4F0] hover:bg-[#E8E8E2] text-[#262624]`}
          >
            <Delete className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => appendToken('/')}
            className={`${btnBase} bg-[#ECF5F3] hover:bg-[#D8EDE8] text-[#0F5C52] text-base`}
          >
            ÷
          </button>
          <button
            type="button"
            onClick={() => appendToken('*')}
            className={`${btnBase} bg-[#ECF5F3] hover:bg-[#D8EDE8] text-[#0F5C52] text-base`}
          >
            ×
          </button>

          {['7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => appendToken(d)}
              className={`${btnBase} bg-[#F9F9F7] hover:bg-[#EFEFEA] border border-[#E8E8E2] text-[#171717] tabular-nums`}
            >
              {toPersianDigits(d)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => appendToken('-')}
            className={`${btnBase} bg-[#ECF5F3] hover:bg-[#D8EDE8] text-[#0F5C52] text-lg`}
          >
            −
          </button>

          {['4', '5', '6'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => appendToken(d)}
              className={`${btnBase} bg-[#F9F9F7] hover:bg-[#EFEFEA] border border-[#E8E8E2] text-[#171717] tabular-nums`}
            >
              {toPersianDigits(d)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => appendToken('+')}
            className={`${btnBase} bg-[#ECF5F3] hover:bg-[#D8EDE8] text-[#0F5C52] text-lg`}
          >
            +
          </button>

          {['1', '2', '3'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => appendToken(d)}
              className={`${btnBase} bg-[#F9F9F7] hover:bg-[#EFEFEA] border border-[#E8E8E2] text-[#171717] tabular-nums`}
            >
              {toPersianDigits(d)}
            </button>
          ))}
          <button
            type="button"
            onClick={handleEvaluate}
            className={`${btnBase} row-span-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white text-lg`}
          >
            =
          </button>

          <button
            type="button"
            onClick={() => appendToken('0')}
            className={`${btnBase} bg-[#F9F9F7] hover:bg-[#EFEFEA] border border-[#E8E8E2] text-[#171717] tabular-nums`}
          >
            ۰
          </button>
          <button
            type="button"
            onClick={() => appendToken('000')}
            className={`${btnBase} bg-[#F4F4F0] hover:bg-[#E8E8E2] border border-[#E2E2DA] text-[#0F5C52] text-xs tabular-nums`}
            title="سه صفر سریع"
          >
            ۰۰۰
          </button>
          <button
            type="button"
            onClick={() => appendToken('.')}
            className={`${btnBase} bg-[#F9F9F7] hover:bg-[#EFEFEA] border border-[#E8E8E2] text-[#171717] text-lg`}
          >
            .
          </button>
        </div>

        {/* Direct Insert / Copy Footer */}
        <div className="px-3 pb-3 pt-1 flex items-center gap-2 bg-white">
          <button
            type="button"
            onClick={handleInsertIntoActiveInput}
            disabled={activeValue === null}
            className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
            title="Shift + Enter"
          >
            <CornerDownLeft className="w-3.5 h-3.5" />
            <span>{canInsertIntoTarget ? 'درج در کادر فعال (Shift+Enter)' : 'کپی نتیجه'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={activeValue === null}
            aria-label="کپی عدد"
            className="min-h-[40px] px-3 rounded-xl border border-[#D8D8D0] hover:bg-[#F4F4F0] disabled:opacity-45 text-[#262624] text-xs font-medium flex items-center justify-center gap-1 transition"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
};
