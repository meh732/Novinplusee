import type { NavTab } from '../components/layout/Sidebar';

export interface KeyboardShortcutItem {
  keys: string[];
  label: string;
  description: string;
  category: 'numpad' | 'actions' | 'navigation' | 'forms';
}

export const NUMPAD_NAV_MAP: Record<string, { tab: NavTab; label: string; digit: string }> = {
  '1': { tab: 'dashboard', label: 'داشبورد', digit: '۱' },
  '2': { tab: 'finance', label: 'مالی و تایید', digit: '۲' },
  '3': { tab: 'cheques', label: 'دفتر چک', digit: '۳' },
  '4': { tab: 'invoices', label: 'فاکتورها', digit: '۴' },
  '5': { tab: 'warehouses', label: 'انبارداری و حواله', digit: '۵' },
  '6': { tab: 'vouchers', label: 'اسناد حسابداری', digit: '۶' },
  '7': { tab: 'expenses', label: 'هزینه‌ها', digit: '۷' },
  '8': { tab: 'contacts', label: 'اشخاص و طرف‌حساب‌ها', digit: '۸' },
  '9': { tab: 'reports', label: 'گزارش‌های مالی', digit: '۹' },
  '0': { tab: 'banks', label: 'بانک و صندوق', digit: '۰' },
};

export const KEYBOARD_SHORTCUTS: KeyboardShortcutItem[] = [
  // Numpad (Right-hand numeric keypad)
  {
    keys: ['Numpad +'],
    label: 'افزودن سه صفر سریع (۰۰۰)',
    description: 'داخل کادرهای مبلغ، عدد را ضربدر ۱٬۰۰۰ می‌کند (مثلاً ۵ ← ۵٬۰۰۰)',
    category: 'numpad',
  },
  {
    keys: ['Numpad -'],
    label: 'حذف سه صفر اضافی',
    description: 'اگر مبلغ به ۰۰۰ ختم شود، سه صفر آخر را برمی‌دارد',
    category: 'numpad',
  },
  {
    keys: ['Numpad Enter'],
    label: 'رفتن به فیلد بعدی',
    description: 'حرکت سریع بین کادرهای فرم با انتخاب خودکار متن برای تایپ فوری',
    category: 'numpad',
  },
  {
    keys: ['Alt', 'Numpad *'],
    label: 'ماشین‌حساب شناور (بدون مزاحمت)',
    description: 'باز یا فعال کردن ماشین‌حساب؛ با کلیک روی فرم سند کیبورد آزاد می‌شود و برای تایپ در ماشین‌حساب روی آن کلیک کنید',
    category: 'numpad',
  },
  {
    keys: ['Alt', 'Numpad /'],
    label: 'جستجو و پرش سریع',
    description: 'باز کردن پنجره فرمان سریع (انتخاب با کلیدهای ۱ تا ۹ نامپد)',
    category: 'numpad',
  },
  {
    keys: ['Alt', 'Numpad +'],
    label: 'افزودن ردیف / منوی ثبت سریع',
    description: 'در فرم فاکتور و سند ردیف جدید اضافه می‌کند؛ در صفحات دیگر منوی ثبت را باز می‌کند',
    category: 'numpad',
  },
  {
    keys: ['Alt', 'Numpad -'],
    label: 'بستن پنجره / بازگشت به داشبورد',
    description: 'بالاترین پنجره باز را می‌بندد یا به داشبورد برمی‌گردد',
    category: 'numpad',
  },
  {
    keys: ['Alt', 'Numpad 0–9'],
    label: 'جابه‌جایی سریع بین بخش‌ها',
    description: '۱:داشبورد، ۲:مالی، ۳:چک، ۴:فاکتور، ۵:انبار، ۶:اسناد، ۷:هزینه، ۸:اشخاص، ۹:گزارش، ۰:بانک',
    category: 'numpad',
  },
  {
    keys: ['Alt', '→ / ←'],
    label: 'عقب و جلو رفتن بین منوها',
    description: 'بازگشت به منوی قبلی یا رفتن به منوی بعدی (همچنین Alt+↑ و Alt+↓ برای حرکت در لیست منو)',
    category: 'numpad',
  },

  // Function & Quick Action Keys
  {
    keys: ['F1'],
    label: 'راهنمای کلیدهای میانبر',
    description: 'باز و بسته کردن همین راهنمای کامل کیبورد و نامپد',
    category: 'actions',
  },
  {
    keys: ['F2'],
    label: 'صدور فاکتور جدید',
    description: 'باز کردن مستقیم پنجره صدور فاکتور فروش/خرید',
    category: 'actions',
  },
  {
    keys: ['F3'],
    label: 'ثبت سند حسابداری جدید',
    description: 'باز کردن پنجره ثبت سند دستی روزنامه',
    category: 'actions',
  },
  {
    keys: ['F4'],
    label: 'ثبت دریافت وجه',
    description: 'دریافت وجه از مشتری به بانک، کارتخوان یا صندوق',
    category: 'actions',
  },
  {
    keys: ['F6'],
    label: 'ثبت پرداخت وجه',
    description: 'ثبت پرداخت یا درخواست پرداخت برای تایید مدیریت',
    category: 'actions',
  },
  {
    keys: ['F7'],
    label: 'ثبت هزینه جدید',
    description: 'باز کردن فرم ثبت هزینه‌های جاری شرکت',
    category: 'actions',
  },
  {
    keys: ['F8', 'Ctrl + K'],
    label: 'فرمان و جستجوی سریع',
    description: 'جستجوی فارسی/انگلیسی برای رفتن به هر بخش یا اجرای عملیات',
    category: 'actions',
  },
  {
    keys: ['F9', 'Ctrl + S'],
    label: 'ذخیره و ثبت نهایی فرم فعال',
    description: 'ثبت فرم یا پنجره باز بدون نیاز به کلیک روی دکمه ذخیره',
    category: 'actions',
  },
  {
    keys: ['F10'],
    label: 'چاپ مستقیم',
    description: 'اجرای دکمه چاپ در پنجره باز (در صورت وجود)',
    category: 'actions',
  },

  // Forms & Navigation
  {
    keys: ['Enter'],
    label: 'فیلد بعدی در فرم‌ها',
    description: 'معادل Tab در استاندارد حسابداری ایران (با حفظ Enter در کادر چندخطی)',
    category: 'forms',
  },
  {
    keys: ['Shift', 'Enter'],
    label: 'فیلد قبلی در فرم‌ها',
    description: 'بازگشت سریع به کادر قبلی در سند و فرم‌ها برای اصلاح مبلغ یا شرح',
    category: 'forms',
  },
  {
    keys: ['تایپ مستقیم'],
    label: 'جستجوی آنی بانک و سرفصل در سند',
    description: 'روی ستون سرفصل سند کافی است اول اسم (مثلاً بانک یا ملت) را تایپ کنید تا فوری پیدا شود',
    category: 'forms',
  },
  {
    keys: ['YYYY/MM/DD'],
    label: 'ویرایش تاریخ بدون پاک شدن ممیز (/)',
    description: 'با موس روی سال/ماه/روز کلیک کنید یا با ↑↓ و اعداد کیبورد بدون حذف ممیز تاریخ را اصلاح کنید',
    category: 'forms',
  },
  {
    keys: ['Esc'],
    label: 'بستن پنجره یا منوی فعال',
    description: 'بستن تمیز بالاترین پنجره، منو یا راهنما بدون از دست رفتن صفحه',
    category: 'forms',
  },
];

const PERSIAN_DIGIT_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function normalizeToEnglishDigits(input: string): string {
  return input
    .replace(/[۰-۹٠-٩]/g, (ch) => PERSIAN_DIGIT_MAP[ch] ?? ch)
    .replace(/[٫،]/g, '.');
}

export function extractDigitFromCode(code: string): string | null {
  if (/^Numpad[0-9]$/.test(code)) return code.slice(6);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  return null;
}

/**
 * Sets value on a React-controlled <input> or <textarea> so React's onChange fires reliably.
 */
export function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor && descriptor.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function isEditableElement(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return false;
}

/**
 * Identifies numeric/currency accounting fields where Numpad '+' (000), '-' and decimal helpers apply.
 */
export function isNumericAccountingInput(el: Element | null): el is HTMLInputElement {
  if (!el || el.tagName !== 'INPUT') return false;
  const input = el as HTMLInputElement;
  if (input.readOnly || input.disabled) return false;
  if (input.dataset.kbNumpad === 'off' || input.dataset.kbCalcInput === 'true') return false;
  if (input.type === 'number') return true;
  if (input.dataset.kbAmount === 'true') return true;
  const mode = (input.inputMode || input.getAttribute('inputmode') || '').toLowerCase();
  if (mode === 'numeric' || mode === 'decimal') {
    // Avoid applying '000' shortcut to phone numbers, national codes, dates, cheque serials, or OTP/passcode fields
    const hint = `${input.id} ${input.name} ${input.placeholder} ${input.getAttribute('aria-label') || ''}`.toLowerCase();
    const nonAmountHints = [
      'phone',
      'mobile',
      'tel',
      'موبایل',
      'تلفن',
      'کد ملی',
      'شناسه',
      'تاریخ',
      'date',
      'صیاد',
      'sayad',
      'سریال',
      'serial',
      'شماره چک',
      'شماره فاکتور',
      'شماره سند',
      'کد پستی',
      'شبا',
      'کارت',
      'حساب',
      'بارکد',
      'barcode',
      'کد کالا',
      'جستجو',
      'search',
    ];
    if (nonAmountHints.some((k) => hint.includes(k))) {
      return false;
    }
    return true;
  }
  return false;
}

/**
 * Checks whether an input is a currency/amount field eligible for the classic Iranian Numpad '+' -> '000' shortcut.
 * Excludes small-count/percentage fields when explicitly marked or named as percentage/tax/date.
 */
export function isThousandShortcutEligible(input: HTMLInputElement): boolean {
  if (!isNumericAccountingInput(input)) return false;
  if (input.dataset.kbThousands === 'off') return false;
  const hint = `${input.id} ${input.name} ${input.placeholder} ${input.getAttribute('aria-label') || ''}`.toLowerCase();
  if (
    hint.includes('درصد') ||
    hint.includes('percent') ||
    hint.includes('tax') ||
    hint.includes('مالیات') ||
    hint.includes('روز') ||
    hint.includes('سال') ||
    hint.includes('ماه')
  ) {
    return false;
  }
  return true;
}

/**
 * Applies the Iranian accounting Numpad '+' (multiply by 1000 / append 000) or '-' (remove trailing 000)
 * while preserving comma formatting if the field uses comma separators.
 */
export function applyAccountingThousandsShortcut(
  input: HTMLInputElement,
  operation: 'add000' | 'remove000'
): boolean {
  const raw = input.value ?? '';
  const hasCommas = /[,٬]/.test(raw);
  const cleaned = normalizeToEnglishDigits(raw).replace(/[,٬\s]/g, '');

  if (operation === 'add000') {
    if (!cleaned || cleaned === '0' || cleaned === '-0') {
      return false;
    }
    if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
      return false;
    }
    let nextNumericStr: string;
    if (cleaned.includes('.')) {
      const num = Number(cleaned);
      if (!Number.isFinite(num)) return false;
      nextNumericStr = String(Math.round(num * 1000 * 10000) / 10000);
    } else {
      // Cap length at 15 digits to stay within JS safe integer precision
      if (cleaned.replace('-', '').length > 12) return false;
      nextNumericStr = `${cleaned}000`;
    }
    const formatted =
      hasCommas && input.type !== 'number' && !nextNumericStr.includes('.')
        ? Number(nextNumericStr).toLocaleString('en-US')
        : nextNumericStr;
    setNativeInputValue(input, formatted);
    try {
      if (input.type !== 'number') {
        input.setSelectionRange(formatted.length, formatted.length);
      }
    } catch {}
    return true;
  }

  // remove000
  if (cleaned.endsWith('000') && cleaned.replace('-', '').length > 3) {
    const trimmed = cleaned.slice(0, -3);
    const formatted =
      hasCommas && input.type !== 'number' && !trimmed.includes('.')
        ? Number(trimmed).toLocaleString('en-US')
        : trimmed;
    setNativeInputValue(input, formatted);
    try {
      if (input.type !== 'number') {
        input.setSelectionRange(formatted.length, formatted.length);
      }
    } catch {}
    return true;
  }
  return false;
}

export function isElementVisible(el: HTMLElement): boolean {
  if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
  const style = getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Finds the topmost visible modal/overlay container in DOM order (respecting z-index).
 */
export function findTopmostModal(): HTMLElement | null {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-kb-modal="true"], div.fixed.inset-0, section.fixed.inset-0'
    )
  ).filter((el) => {
    if (!isElementVisible(el)) return false;
    // Ignore pure transparent backdrop divs that contain no children
    if (el.children.length === 0 && el.tagName === 'DIV') return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 200 && rect.height >= 120;
  });

  if (candidates.length === 0) return null;

  // Sort by computed z-index ascending, keeping DOM order as tie-breaker
  candidates.sort((a, b) => {
    const za = parseInt(getComputedStyle(a).zIndex || '0', 10) || 0;
    const zb = parseInt(getComputedStyle(b).zIndex || '0', 10) || 0;
    return za - zb;
  });

  return candidates[candidates.length - 1];
}

/**
 * Moves focus to the next (or previous) form input/select/textarea/submit control within
 * the active form, topmost modal, or main workspace.
 */
export function focusNextFormField(current: HTMLElement, reverse = false): boolean {
  const container =
    current.closest<HTMLElement>('[data-kb-scope="true"]') ||
    current.closest<HTMLElement>('form') ||
    findTopmostModal() ||
    document.querySelector<HTMLElement>('main') ||
    document.body;

  const selector = [
    'input:not([type="hidden"]):not([type="file"]):not([disabled]):not([readonly]):not([tabindex="-1"])',
    'select:not([disabled]):not([tabindex="-1"])',
    'textarea:not([disabled]):not([readonly]):not([tabindex="-1"])',
    'button[type="submit"]:not([disabled]):not([tabindex="-1"])',
    '[data-kb-save="true"]:not([disabled])',
  ].join(', ');

  const controls = Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => isElementVisible(el) && el.dataset.kbSkipFocus !== 'true'
  );

  const currentIdx = controls.indexOf(current);
  if (currentIdx === -1) return false;

  const nextIdx = reverse ? currentIdx - 1 : currentIdx + 1;
  if (nextIdx < 0 || nextIdx >= controls.length) return false;

  const target = controls[nextIdx];
  target.focus();
  if (
    target instanceof HTMLInputElement &&
    target.type !== 'checkbox' &&
    target.type !== 'radio' &&
    target.type !== 'date' &&
    target.type !== 'button'
  ) {
    try {
      target.select();
    } catch {}
  }
  return true;
}

/**
 * Focuses the first editable input inside a modal container.
 */
export function focusFirstInputInContainer(container: HTMLElement): boolean {
  const selector = [
    '[data-kb-autofocus="true"]:not([disabled])',
    'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([disabled]):not([readonly])',
    'select:not([disabled])',
    'textarea:not([disabled]):not([readonly])',
  ].join(', ');
  const first = Array.from(container.querySelectorAll<HTMLElement>(selector)).find((el) =>
    isElementVisible(el)
  );
  if (!first) return false;
  first.focus();
  if (first instanceof HTMLInputElement && first.type !== 'date') {
    try {
      first.select();
    } catch {}
  }
  return true;
}

/**
 * Attempts to save/submit the topmost modal or active form (F9 / Ctrl+S / Ctrl+Enter).
 */
export function triggerTopmostSave(activeElement?: Element | null): boolean {
  const modal = findTopmostModal();
  const scope: HTMLElement | null =
    modal ||
    (activeElement instanceof HTMLElement ? activeElement.closest('form') : null) ||
    document.querySelector<HTMLElement>('main form');

  if (!scope) return false;

  // 1. Explicit data-kb-save button
  const explicit = Array.from(
    scope.querySelectorAll<HTMLButtonElement>('[data-kb-save="true"]:not([disabled])')
  ).find((b) => isElementVisible(b));
  if (explicit) {
    explicit.click();
    return true;
  }

  // 2. Native submit button
  const submitBtns = Array.from(
    scope.querySelectorAll<HTMLButtonElement>('button[type="submit"]:not([disabled])')
  ).filter((b) => isElementVisible(b));
  if (submitBtns.length > 0) {
    submitBtns[submitBtns.length - 1].click();
    return true;
  }

  // 3. Fallback: primary Persian save button inside a modal
  if (modal) {
    const saveKeywords = ['ثبت نهایی', 'ذخیره و ثبت', 'ذخیره تغییرات', 'ذخیره', 'ثبت فاکتور', 'ثبت سند', 'ثبت هزینه', 'ثبت'];
    const buttons = Array.from(modal.querySelectorAll<HTMLButtonElement>('button:not([disabled])')).filter(
      (b) => isElementVisible(b)
    );
    for (const kw of saveKeywords) {
      const match = buttons.find((b) => {
        const text = (b.textContent || '').trim();
        return text.includes(kw) && !text.includes('انصراف') && !text.includes('بستن') && !text.includes('حذف');
      });
      if (match) {
        match.click();
        return true;
      }
    }
  }

  return false;
}

/**
 * Attempts to close the topmost visible modal cleanly (Esc / Alt+NumpadSubtract).
 */
export function triggerTopmostClose(): boolean {
  const modal = findTopmostModal();
  if (!modal) return false;

  // 1. Explicit data-kb-close button
  const explicit = Array.from(
    modal.querySelectorAll<HTMLElement>('[data-kb-close="true"]')
  ).find((el) => isElementVisible(el));
  if (explicit) {
    explicit.click();
    return true;
  }

  // 2. Aria-label close button
  const ariaClose = Array.from(
    modal.querySelectorAll<HTMLButtonElement>('button[aria-label*="بستن"], button[aria-label*="close" i]')
  ).find((b) => isElementVisible(b));
  if (ariaClose) {
    ariaClose.click();
    return true;
  }

  // 3. Cancel/Close text button
  const textClose = Array.from(modal.querySelectorAll<HTMLButtonElement>('button:not([disabled])')).find(
    (b) => {
      if (!isElementVisible(b)) return false;
      const t = (b.textContent || '').trim();
      return t === 'انصراف' || t === 'بستن' || t === 'لغو';
    }
  );
  if (textClose) {
    textClose.click();
    return true;
  }

  // 4. Small icon-only X button in modal header (first button with svg and empty text)
  const iconClose = Array.from(modal.querySelectorAll<HTMLButtonElement>('button')).find((b) => {
    if (!isElementVisible(b)) return false;
    const text = (b.textContent || '').trim();
    const hasSvg = Boolean(b.querySelector('svg'));
    const rect = b.getBoundingClientRect();
    return text === '' && hasSvg && rect.width <= 48 && rect.height <= 48;
  });
  if (iconClose) {
    iconClose.click();
    return true;
  }

  // 5. Clickable backdrop inside modal overlay
  const backdrop = modal.querySelector<HTMLElement>(':scope > div.absolute.inset-0');
  if (backdrop) {
    backdrop.click();
    return true;
  }

  return false;
}

/**
 * Triggers print button inside the topmost modal (F10).
 */
export function triggerTopmostPrint(): boolean {
  const modal = findTopmostModal();
  if (!modal) return false;

  const explicit = Array.from(
    modal.querySelectorAll<HTMLButtonElement>('[data-kb-print="true"]:not([disabled])')
  ).find((b) => isElementVisible(b));
  if (explicit) {
    explicit.click();
    return true;
  }

  const printBtn = Array.from(modal.querySelectorAll<HTMLButtonElement>('button:not([disabled])')).find(
    (b) => {
      if (!isElementVisible(b)) return false;
      const text = (b.textContent || '').trim();
      return text.includes('چاپ');
    }
  );
  if (printBtn) {
    printBtn.click();
    return true;
  }
  return false;
}

/**
 * Triggers adding a new line item inside an open Invoice/Voucher modal (Alt + Numpad+).
 */
export function triggerTopmostAddRow(): boolean {
  const modal = findTopmostModal();
  if (!modal) return false;

  const explicit = Array.from(
    modal.querySelectorAll<HTMLButtonElement>('[data-kb-add-row="true"]:not([disabled])')
  ).find((b) => isElementVisible(b));
  if (explicit) {
    explicit.click();
    return true;
  }

  const addRowBtn = Array.from(modal.querySelectorAll<HTMLButtonElement>('button:not([disabled])')).find(
    (b) => {
      if (!isElementVisible(b)) return false;
      const text = (b.textContent || '').trim();
      return text.includes('افزودن ردیف') || text.includes('ردیف جدید');
    }
  );
  if (addRowBtn) {
    addRowBtn.click();
    return true;
  }
  return false;
}

/**
 * Safe recursive-descent arithmetic parser for the Numpad Accounting Calculator.
 * Supports +, -, *, /, parentheses, decimals, and Persian/Arabic digits.
 * Never uses eval() or new Function().
 */
export function evaluateSafeArithmetic(expression: string): number | null {
  const normalized = normalizeToEnglishDigits(expression)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/[,٬\s]/g, '');

  if (!normalized) return null;
  if (!/^[0-9+\-*/().]+$/.test(normalized)) return null;

  let pos = 0;

  const parseExpression = (): number => {
    let left = parseTerm();
    while (pos < normalized.length && (normalized[pos] === '+' || normalized[pos] === '-')) {
      const op = normalized[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (pos < normalized.length && (normalized[pos] === '*' || normalized[pos] === '/')) {
      const op = normalized[pos++];
      const right = parseFactor();
      if (op === '*') {
        left *= right;
      } else {
        if (right === 0) throw new Error('DIV_ZERO');
        left /= right;
      }
    }
    return left;
  };

  const parseFactor = (): number => {
    if (normalized[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (normalized[pos] === '-') {
      pos++;
      return -parseFactor();
    }
    if (normalized[pos] === '(') {
      pos++;
      const val = parseExpression();
      if (normalized[pos] !== ')') throw new Error('UNCLOSED_PAREN');
      pos++;
      return val;
    }
    const start = pos;
    let hasDot = false;
    while (pos < normalized.length) {
      const ch = normalized[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !hasDot) {
        hasDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (start === pos) throw new Error('EXPECTED_NUMBER');
    const num = Number(normalized.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('INVALID_NUMBER');
    return num;
  };

  try {
    const result = parseExpression();
    if (pos !== normalized.length || !Number.isFinite(result)) return null;
    // Eliminate binary floating-point noise like 0.1 + 0.2 = 0.30000000000000004
    return Math.round(result * 1e8) / 1e8;
  } catch {
    return null;
  }
}
