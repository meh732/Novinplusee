import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  X,
  LayoutDashboard,
  Coins,
  FileCheck2,
  Receipt,
  Warehouse,
  FileSpreadsheet,
  CreditCard,
  Users,
  BarChart3,
  Landmark,
  Package,
  Network,
  MessageSquare,
  ShieldCheck,
  Settings,
  Calculator,
  Keyboard,
  ArrowDownLeft,
  ArrowUpRight,
  Database,
  CornerDownLeft,
  Layers,
} from 'lucide-react';
import type { NavTab } from '../layout/Sidebar';
import { navTabToSectionKey } from '../layout/Sidebar';
import { extractDigitFromCode, normalizeToEnglishDigits } from '../../utils/keyboardEngine';
import { toPersianDigits } from '../../utils/dateUtils';

interface CommandItem {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  group: 'action' | 'navigation' | 'tool';
  shortcutHint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

interface KeyboardCommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  canAccessSection: (sectionKey: ReturnType<typeof navTabToSectionKey>) => boolean;
  canCreate: boolean;
  canManageBackup: boolean;
  onNavigate: (tab: NavTab) => void;
  onOpenInvoice: () => void;
  onOpenVoucher: () => void;
  onOpenReceipt: () => void;
  onOpenPayment: () => void;
  onOpenExpense: () => void;
  onOpenBackup: () => void;
  onOpenCalculator: () => void;
  onOpenShortcuts: () => void;
  onToggleCurrency: () => void;
  currency: string;
}

export const KeyboardCommandPalette: React.FC<KeyboardCommandPaletteProps> = ({
  isOpen,
  onClose,
  canAccessSection,
  canCreate,
  canManageBackup,
  onNavigate,
  onOpenInvoice,
  onOpenVoucher,
  onOpenReceipt,
  onOpenPayment,
  onOpenExpense,
  onOpenBackup,
  onOpenCalculator,
  onOpenShortcuts,
  onToggleCurrency,
  currency,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const allCommands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [];

    if (canCreate) {
      items.push(
        {
          id: 'act-invoice',
          title: 'صدور فاکتور فروش / خرید جدید',
          subtitle: 'ثبت اقلام کالا، تخفیف، مالیات و سند خودکار',
          keywords: 'فاکتور فروش خرید invoice f2',
          group: 'action',
          shortcutHint: 'F2',
          icon: Receipt,
          run: onOpenInvoice,
        },
        {
          id: 'act-voucher',
          title: 'ثبت سند حسابداری جدید',
          subtitle: 'ثبت سند دستی بدهکار و بستانکار در دفتر روزنامه',
          keywords: 'سند حسابداری روزنامه voucher f3',
          group: 'action',
          shortcutHint: 'F3',
          icon: FileSpreadsheet,
          run: onOpenVoucher,
        },
        {
          id: 'act-receipt',
          title: 'ثبت دریافت وجه از مشتری',
          subtitle: 'واریز به بانک، کارتخوان یا صندوق',
          keywords: 'دریافت وجه واریز مشتری receipt f4',
          group: 'action',
          shortcutHint: 'F4',
          icon: ArrowDownLeft,
          run: onOpenReceipt,
        },
        {
          id: 'act-payment',
          title: 'ثبت پرداخت وجه / درخواست پرداخت',
          subtitle: 'پرداخت به تامین‌کننده یا ارسال به کارتابل تایید',
          keywords: 'پرداخت وجه تسویه کارتابل payment f6',
          group: 'action',
          shortcutHint: 'F6',
          icon: ArrowUpRight,
          run: onOpenPayment,
        },
        {
          id: 'act-expense',
          title: 'ثبت هزینه جدید',
          subtitle: 'ثبت هزینه‌های جاری شرکت و کسر از حساب',
          keywords: 'هزینه جاری expense f7',
          group: 'action',
          shortcutHint: 'F7',
          icon: CreditCard,
          run: onOpenExpense,
        }
      );
    }

    const navDefs: Array<{
      tab: NavTab;
      title: string;
      subtitle: string;
      keywords: string;
      shortcutHint?: string;
      icon: React.ComponentType<{ className?: string }>;
    }> = [
      {
        tab: 'dashboard',
        title: 'داشبورد مدیریت',
        subtitle: 'خلاصه وضعیت مالی، نقدینگی و نمودارها',
        keywords: 'داشبورد خانه dashboard 1',
        shortcutHint: 'Alt+1',
        icon: LayoutDashboard,
      },
      {
        tab: 'finance',
        title: 'عملیات مالی و کارتابل تایید',
        subtitle: 'دریافت‌ها، پرداخت‌ها و تایید مدیریت',
        keywords: 'مالی کارتابل تایید finance 2',
        shortcutHint: 'Alt+2',
        icon: Coins,
      },
      {
        tab: 'cheques',
        title: 'دفتر چک و رأس‌گیری',
        subtitle: 'عملیات گروهی سریع چک، پشت‌نمره و وصول',
        keywords: 'چک دفتر چک صیاد راس cheque 3',
        shortcutHint: 'Alt+3',
        icon: FileCheck2,
      },
      {
        tab: 'invoices',
        title: 'لیست فاکتورهای فروش و خرید',
        subtitle: 'مدیریت، چاپ و تسویه فاکتورها',
        keywords: 'فاکتورها لیست فروش خرید invoices 4',
        shortcutHint: 'Alt+4',
        icon: Receipt,
      },
      {
        tab: 'warehouses',
        title: 'انبارداری، حواله و کاردکس کالا',
        subtitle: 'انبارها، بیجک خروج و گزارش دقیق موجودی',
        keywords: 'انبار حواله بیجک کاردکس warehouse 5',
        shortcutHint: 'Alt+5',
        icon: Warehouse,
      },
      {
        tab: 'vouchers',
        title: 'اسناد حسابداری و دفتر روزنامه',
        subtitle: 'مرور، ویرایش و چاپ اسناد ثبت‌شده',
        keywords: 'اسناد روزنامه دفتر کل vouchers 6',
        shortcutHint: 'Alt+6',
        icon: FileSpreadsheet,
      },
      {
        tab: 'expenses',
        title: 'مدیریت هزینه‌ها',
        subtitle: 'گزارش و ثبت هزینه‌های عملیاتی',
        keywords: 'هزینه ها expenses 7',
        shortcutHint: 'Alt+7',
        icon: CreditCard,
      },
      {
        tab: 'contacts',
        title: 'اشخاص، مشتریان و تامین‌کنندگان',
        subtitle: 'حساب تفصیلی، مانده و گردش اشخاص',
        keywords: 'اشخاص مشتری فروشنده طرف حساب contacts 8',
        shortcutHint: 'Alt+8',
        icon: Users,
      },
      {
        tab: 'reports',
        title: 'گزارش‌های مالی و مدیریتی',
        subtitle: 'تراز آزمایشی، سود و زیان، بدهکاران و بستانکاران',
        keywords: 'گزارش تراز سود زیان reports 9',
        shortcutHint: 'Alt+9',
        icon: BarChart3,
      },
      {
        tab: 'weaving',
        title: 'مدیریت نخ و بافندگی (مانده نخ نزد بافندگان)',
        subtitle: 'تحویل نخ، دریافت طاقه، کسر ضایعات و گزارش مدیریتی مستقل',
        keywords: 'نخ بافندگی بافنده طاقه پارچه ضایعات weaving yarn',
        icon: Layers,
      },
      {
        tab: 'banks',
        title: 'حساب‌های بانکی و صندوق',
        subtitle: 'موجودی بانک‌ها، کارتخوان و صندوق نقد',
        keywords: 'بانک صندوق کارتخوان banks 0',
        shortcutHint: 'Alt+0',
        icon: Landmark,
      },
      {
        tab: 'products',
        title: 'کالاها و خدمات',
        subtitle: 'لیست کالا، قیمت‌گذاری و بارکد',
        keywords: 'کالا خدمات محصول بارکد products',
        icon: Package,
      },
      {
        tab: 'accounts',
        title: 'کدینگ و سرفصل‌های حسابداری',
        subtitle: 'ساختار گروه، کل، معین و تفصیلی',
        keywords: 'کدینگ سرفصل معین کل accounts',
        icon: Network,
      },
      {
        tab: 'chat',
        title: 'گفتگوی داخلی تیم',
        subtitle: 'پیام مستقیم، گروه و ارسال گزارش',
        keywords: 'گفتگو چت پیام chat',
        icon: MessageSquare,
      },
      {
        tab: 'users_audit',
        title: 'کاربران، نقش‌ها و گزارش عملکرد',
        subtitle: 'مدیریت دسترسی و تاریخچه عملیات کاربران',
        keywords: 'کاربران دسترسی نقش لاگ audit users',
        icon: ShieldCheck,
      },
      {
        tab: 'settings',
        title: 'تنظیمات شرکت و سال مالی',
        subtitle: 'اطلاعات شرکت، سال مالی و پیکربندی سامانه',
        keywords: 'تنظیمات سال مالی شرکت settings',
        icon: Settings,
      },
    ];

    for (const nav of navDefs) {
      if (nav.tab === 'chat' || canAccessSection(navTabToSectionKey(nav.tab))) {
        items.push({
          id: `nav-${nav.tab}`,
          title: nav.title,
          subtitle: nav.subtitle,
          keywords: nav.keywords,
          group: 'navigation',
          shortcutHint: nav.shortcutHint,
          icon: nav.icon,
          run: () => onNavigate(nav.tab),
        });
      }
    }

    items.push(
      {
        id: 'tool-calc',
        title: 'ماشین‌حساب حسابداری (Numpad)',
        subtitle: 'محاسبه سریع و درج مستقیم حاصل در کادر فعال',
        keywords: 'ماشین حساب calculator numpad',
        group: 'tool',
        shortcutHint: 'Alt+*',
        icon: Calculator,
        run: onOpenCalculator,
      },
      {
        id: 'tool-shortcuts',
        title: 'راهنمای کامل کلیدهای میانبر کیبورد',
        subtitle: 'لیست کلیدهای نامپد، کلیدهای F1 تا F10 و فرم‌ها',
        keywords: 'راهنما کیبورد میانبر کلید shortcuts f1',
        group: 'tool',
        shortcutHint: 'F1',
        icon: Keyboard,
        run: onOpenShortcuts,
      },
      {
        id: 'tool-currency',
        title: `تغییر واحد پول (${currency} ⇄ ${currency === 'تومان' ? 'ریال' : 'تومان'})`,
        subtitle: 'تغییر فوری نمایش مبالغ بین تومان و ریال',
        keywords: 'واحد پول ریال تومان currency',
        group: 'tool',
        icon: Coins,
        run: onToggleCurrency,
      }
    );

    if (canManageBackup) {
      items.push({
        id: 'tool-backup',
        title: 'مدیریت پشتیبان‌گیری دیتابیس (.sql)',
        subtitle: 'تهیه نسخه پشتیبان و بازیابی اطلاعات',
        keywords: 'پشتیبان بکاپ دیتابیس backup sql',
        group: 'tool',
        icon: Database,
        run: onOpenBackup,
      });
    }

    return items;
  }, [
    canCreate,
    canAccessSection,
    canManageBackup,
    onNavigate,
    onOpenInvoice,
    onOpenVoucher,
    onOpenReceipt,
    onOpenPayment,
    onOpenExpense,
    onOpenBackup,
    onOpenCalculator,
    onOpenShortcuts,
    onToggleCurrency,
    currency,
  ]);

  const filtered = useMemo(() => {
    const q = normalizeToEnglishDigits(query).trim().toLowerCase();
    if (!q) return allCommands;
    return allCommands.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [allCommands, query]);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Keep selected item scrolled into view
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeRow = listRef.current.querySelector<HTMLElement>(`[data-cmd-idx="${selectedIndex}"]`);
    activeRow?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, isOpen]);

  const executeItem = (item: CommandItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  if (!isOpen) return null;

  return (
    <div
      data-kb-utility="true"
      data-kb-modal="true"
      className="fixed inset-0 z-[75] flex items-start justify-center pt-12 sm:pt-20 px-3 bg-neutral-950/45 backdrop-blur-[2px]"
    >
      <div onClick={onClose} className="absolute inset-0" />
      <div
        dir="rtl"
        className="relative z-10 w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-[#D8D8D0] overflow-hidden flex flex-col max-h-[75dvh]"
      >
        {/* Search Input */}
        <div className="px-4 py-3 border-b border-[#E5E5DF] flex items-center gap-2.5 bg-[#FBFBF9]">
          <Search className="w-4 h-4 text-[#0F5C52] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            data-kb-enter="native"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.code === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
                return;
              }
              if (e.code === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
                );
                return;
              }
              if (e.code === 'Enter' || e.code === 'NumpadEnter') {
                e.preventDefault();
                executeItem(filtered[selectedIndex]);
                return;
              }
              // When search is empty, Numpad 1..9 picks that numbered command immediately!
              if (!query && !e.altKey && !e.ctrlKey && !e.metaKey && e.code.startsWith('Numpad')) {
                const digit = extractDigitFromCode(e.code);
                if (digit && digit >= '1' && digit <= '9') {
                  const idx = Number(digit) - 1;
                  if (filtered[idx]) {
                    e.preventDefault();
                    executeItem(filtered[idx]);
                  }
                }
              }
            }}
            placeholder="جستجوی بخش یا عملیات (یا با ۱ تا ۹ نامپد فوری انتخاب کنید)..."
            className="flex-1 bg-transparent text-sm text-[#171717] placeholder:text-[#8A8A82] outline-none"
          />
          <button
            type="button"
            data-kb-close="true"
            onClick={onClose}
            aria-label="بستن جستجوی سریع"
            className="p-1.5 rounded-lg text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div ref={listRef} className="overflow-y-auto flex-1 p-1.5 divide-y divide-[#F4F4F0]">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8A8A82]">
              موردی با این عبارت پیدا نشد.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIndex;
              const numpadQuickBadge = !query && idx < 9 ? toPersianDigits(idx + 1) : null;

              return (
                <button
                  key={item.id}
                  type="button"
                  data-cmd-idx={idx}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => executeItem(item)}
                  className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-right transition ${
                    isSelected
                      ? 'bg-[#ECF5F3] text-[#0F5C52]'
                      : 'bg-white text-[#171717] hover:bg-[#F7F7F5]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {numpadQuickBadge && (
                      <span
                        className={`hidden sm:flex w-5 h-5 rounded-md text-[10.5px] font-bold items-center justify-center shrink-0 tabular-nums ${
                          isSelected
                            ? 'bg-[#0F5C52] text-white'
                            : 'bg-[#F2F2EE] text-[#5C5C57]'
                        }`}
                      >
                        {numpadQuickBadge}
                      </span>
                    )}
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-white text-[#0F5C52] shadow-xs'
                          : 'bg-[#F4F4F0] text-[#5C5C57]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{item.title}</div>
                      <div className="text-[11px] text-[#7A7A72] truncate">{item.subtitle}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.shortcutHint && (
                      <kbd
                        dir="ltr"
                        className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded border border-[#D8D8D0] bg-white text-[#5C5C57]"
                      >
                        {item.shortcutHint}
                      </kbd>
                    )}
                    {isSelected && <CornerDownLeft className="w-3.5 h-3.5 text-[#0F5C52]" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 bg-[#F7F7F5] border-t border-[#E5E5DF] flex items-center justify-between text-[10.5px] text-[#6B6B63]">
          <div className="flex items-center gap-3">
            <span>↑↓ انتخاب</span>
            <span>Enter اجرا</span>
            <span className="hidden sm:inline">Numpad ۱–۹ انتخاب فوری</span>
          </div>
          <span>Esc بستن</span>
        </div>
      </div>
    </div>
  );
};
