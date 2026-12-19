import React, { useRef } from 'react';
import { getCurrentShamsiDate } from '../../utils/dateUtils';
import { normalizeToEnglishDigits } from '../../utils/keyboardEngine';

interface ShamsiDateInputProps {
  id?: string;
  value: string;
  onChange: (nextDate: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  name?: string;
}

/**
 * Ensures any partial or full Shamsi string maps cleanly to a 10-char YYYY/MM/DD template.
 */
function ensureMaskedShamsi(raw: string): string {
  const fallback = getCurrentShamsiDate();
  const normalized = normalizeToEnglishDigits(raw || '').trim();
  const parts = normalized.split(/[\/\-.\s]+/).filter(Boolean);
  if (parts.length === 3) {
    const y = parts[0].replace(/\D/g, '').padEnd(4, '0').slice(0, 4);
    const m = parts[1].replace(/\D/g, '').padStart(2, '0').slice(-2);
    const d = parts[2].replace(/\D/g, '').padStart(2, '0').slice(-2);
    return `${y}/${m}/${d}`;
  }
  const digits = normalized.replace(/\D/g, '');
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}/${digits.slice(4, 6)}/${digits.slice(6, 8)}`;
  }
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(normalized)) {
    return normalized;
  }
  return fallback;
}

function getSegmentRange(cursorPos: number): [number, number] {
  if (cursorPos <= 4) return [0, 4]; // Year
  if (cursorPos <= 7) return [5, 7]; // Month
  return [8, 10]; // Day
}

function clampDateParts(masked: string): string {
  const y = Math.min(1599, Math.max(1300, parseInt(masked.slice(0, 4), 10) || 1405));
  let m = parseInt(masked.slice(5, 7), 10) || 1;
  if (m < 1) m = 1;
  if (m > 12) m = 12;
  const maxDay = m <= 6 ? 31 : 30;
  let d = parseInt(masked.slice(8, 10), 10) || 1;
  if (d < 1) d = 1;
  if (d > maxDay) d = maxDay;
  return `${String(y).padStart(4, '0')}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
}

/**
 * Masked Shamsi Date Input (YYYY/MM/DD) where '/' separators are permanently locked.
 * - Mouse/Touch: clicking Year, Month, or Day selects that segment for immediate overwrite without touching '/'.
 * - Keyboard/Numpad: typing digits overwrites cleanly & skips '/', Backspace/Delete never remove '/',
 *   ArrowUp/ArrowDown increment/decrement the active segment, and Persian digits are accepted natively.
 */
export const ShamsiDateInput: React.FC<ShamsiDateInputProps> = ({
  id,
  value,
  onChange,
  onKeyDown,
  placeholder = '1405/01/01',
  className = 'ledger-input font-mono text-center tabular-nums',
  required = false,
  disabled = false,
  name,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastClickedSegmentRef = useRef<string | null>(null);

  const displayValue = /^\d{4}\/\d{2}\/\d{2}$/.test(normalizeToEnglishDigits(value || ''))
    ? normalizeToEnglishDigits(value)
    : value || '';

  const setCursorAsync = (start: number, end: number = start) => {
    window.requestAnimationFrame(() => {
      if (inputRef.current && document.activeElement === inputRef.current) {
        try {
          inputRef.current.setSelectionRange(start, end);
        } catch {}
      }
    });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    // If user dragged to make a custom selection, respect it
    if (el.selectionStart !== el.selectionEnd) return;
    const masked = ensureMaskedShamsi(el.value);
    if (masked !== el.value) {
      onChange(masked);
    }
    const pos = el.selectionStart ?? 0;
    const [segStart, segEnd] = getSegmentRange(pos);
    const segKey = `${segStart}-${segEnd}`;
    // First click on a segment selects the whole segment (e.g. Day "28" -> type "15");
    // second click inside the same segment lets the user place a single-digit caret.
    if (lastClickedSegmentRef.current !== segKey) {
      lastClickedSegmentRef.current = segKey;
      setCursorAsync(segStart, segEnd);
    } else {
      lastClickedSegmentRef.current = null;
      const safePos = pos === 4 ? 5 : pos === 7 ? 8 : Math.min(pos, 9);
      setCursorAsync(safePos, safePos);
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    const masked = ensureMaskedShamsi(e.currentTarget.value);
    if (masked !== e.currentTarget.value) {
      onChange(masked);
    }
    // Highlight the Day segment by default on keyboard focus (most frequently edited),
    // or full date if user prefers typing from Year; selecting Day or Year:
    // Actually selecting Day (8, 10) or Year (0, 4)? In accounting, users most often change Day or Month,
    // and selecting Day (8, 10) or full date? If we select Year (0, 4), typing 14050328 flows through Year -> Month -> Day seamlessly!
    // Let's select Day (8, 10) on click-day, and on Tab/Enter focus select Year (0, 4) so typing a full date or using arrows works intuitively.
    lastClickedSegmentRef.current = '0-4';
    setCursorAsync(0, 4);
  };

  const handleBlur = () => {
    lastClickedSegmentRef.current = null;
    if (!value) return;
    const normalized = clampDateParts(ensureMaskedShamsi(value));
    if (normalized !== value) {
      onChange(normalized);
    }
  };

  const handleKeyDownInternal = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      onKeyDown?.(e);
      return;
    }

    const el = e.currentTarget;
    const masked = ensureMaskedShamsi(el.value);
    const selStart = el.selectionStart ?? 0;
    const selEnd = el.selectionEnd ?? selStart;

    // Pass Enter / Tab / Escape straight through to parent form & global keyboard engine
    if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'Escape') {
      const clamped = clampDateParts(masked);
      if (clamped !== value) onChange(clamped);
      onKeyDown?.(e);
      return;
    }

    // ArrowUp / ArrowDown: increment or decrement active segment (Year / Month / Day)
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const delta = e.key === 'ArrowUp' ? 1 : -1;
      const [segStart, segEnd] = getSegmentRange(selStart);
      let y = parseInt(masked.slice(0, 4), 10) || 1405;
      let m = parseInt(masked.slice(5, 7), 10) || 1;
      let d = parseInt(masked.slice(8, 10), 10) || 1;

      if (segStart === 0) {
        y = Math.min(1599, Math.max(1300, y + delta));
      } else if (segStart === 5) {
        m += delta;
        if (m > 12) m = 1;
        if (m < 1) m = 12;
      } else {
        const maxDay = m <= 6 ? 31 : 30;
        d += delta;
        if (d > maxDay) d = 1;
        if (d < 1) d = maxDay;
      }

      const maxDay = m <= 6 ? 31 : 30;
      if (d > maxDay) d = maxDay;
      const next = `${String(y).padStart(4, '0')}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
      onChange(next);
      setCursorAsync(segStart, segEnd);
      return;
    }

    // ArrowLeft / ArrowRight: jump smoothly across segments or skip '/'
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      let nextPos = selStart > 0 ? selStart - 1 : 0;
      if (nextPos === 4) nextPos = 3;
      if (nextPos === 7) nextPos = 6;
      lastClickedSegmentRef.current = null;
      setCursorAsync(nextPos, nextPos);
      return;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      let nextPos = selEnd < 10 ? selEnd + 1 : 10;
      if (nextPos === 4) nextPos = 5;
      if (nextPos === 7) nextPos = 8;
      lastClickedSegmentRef.current = null;
      setCursorAsync(nextPos, nextPos);
      return;
    }

    // Slash '/' jumps to the next segment (Year -> Month -> Day)
    if (e.key === '/' || e.code === 'NumpadDivide') {
      e.preventDefault();
      if (selStart <= 4) {
        setCursorAsync(5, 7);
      } else if (selStart <= 7) {
        setCursorAsync(8, 10);
      }
      return;
    }

    // Backspace: NEVER delete '/', replace previous digit with '0' and step left cleanly
    if (e.key === 'Backspace') {
      e.preventDefault();
      const chars = masked.split('');
      if (selEnd > selStart) {
        // Clear all digits inside selection, keeping '/' intact
        for (let i = selStart; i < Math.min(selEnd, 10); i++) {
          if (i !== 4 && i !== 7) chars[i] = '0';
        }
        onChange(chars.join(''));
        const cursor = selStart === 4 ? 5 : selStart === 7 ? 8 : selStart;
        setCursorAsync(cursor, cursor);
      } else {
        let pos = selStart - 1;
        if (pos === 7) pos = 6;
        if (pos === 4) pos = 3;
        if (pos >= 0) {
          chars[pos] = '0';
          onChange(chars.join(''));
          setCursorAsync(pos, pos);
        }
      }
      return;
    }

    // Delete: NEVER delete '/', replace digit at cursor with '0'
    if (e.key === 'Delete') {
      e.preventDefault();
      const chars = masked.split('');
      let pos = selStart;
      if (pos === 4) pos = 5;
      if (pos === 7) pos = 8;
      if (pos < 10) {
        chars[pos] = '0';
        onChange(chars.join(''));
        setCursorAsync(pos, pos);
      }
      return;
    }

    // Digit input (English, Persian ۰-۹, Arabic ٠-٩, and Right-hand Numpad)
    const digit = normalizeToEnglishDigits(e.key);
    if (/^[0-9]$/.test(digit)) {
      e.preventDefault();
      const chars = masked.split('');
      let writePos = selStart;
      if (writePos === 4) writePos = 5;
      if (writePos === 7) writePos = 8;
      if (writePos >= 10) writePos = 8;

      chars[writePos] = digit;

      // Smart advance cursor skipping '/'
      let nextPos = writePos + 1;
      if (nextPos === 4) nextPos = 5;
      if (nextPos === 7) nextPos = 8;

      // Gently clamp Month once both Month digits are entered
      if (writePos === 6) {
        const mVal = parseInt(`${chars[5]}${chars[6]}`, 10);
        if (mVal > 12) {
          chars[5] = '1';
          chars[6] = '2';
        } else if (mVal === 0) {
          chars[5] = '0';
          chars[6] = '1';
        }
      }
      // Gently clamp Day once both Day digits are entered
      if (writePos === 9) {
        const mVal = parseInt(`${chars[5]}${chars[6]}`, 10) || 1;
        const maxDay = mVal <= 6 ? 31 : 30;
        const dVal = parseInt(`${chars[8]}${chars[9]}`, 10);
        if (dVal > maxDay) {
          const s = String(maxDay);
          chars[8] = s[0];
          chars[9] = s[1];
        } else if (dVal === 0) {
          chars[8] = '0';
          chars[9] = '1';
        }
      }

      onChange(chars.join(''));
      lastClickedSegmentRef.current = null;
      setCursorAsync(nextPos, nextPos);
      return;
    }

    // Block arbitrary letters that would corrupt YYYY/MM/DD
    if (e.key.length === 1) {
      e.preventDefault();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    const normalized = clampDateParts(ensureMaskedShamsi(pasted));
    onChange(normalized);
  };

  return (
    <input
      ref={inputRef}
      id={id}
      name={name}
      type="text"
      inputMode="numeric"
      dir="ltr"
      data-kb-numpad="off"
      value={displayValue}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onMouseUp={handleMouseUp}
      onKeyDown={handleKeyDownInternal}
      onPaste={handlePaste}
      onChange={(e) => {
        // Fallback for Android IME virtual keyboards that don't emit standard keydown keys
        const raw = normalizeToEnglishDigits(e.target.value);
        const digits = raw.replace(/\D/g, '');
        if (digits.length >= 8) {
          onChange(clampDateParts(`${digits.slice(0, 4)}/${digits.slice(4, 6)}/${digits.slice(6, 8)}`));
        } else {
          onChange(raw);
        }
      }}
      placeholder={placeholder}
      className={className}
      required={required}
      disabled={disabled}
      autoComplete="off"
      spellCheck={false}
    />
  );
};
