import React, { useState, useRef, useEffect, useMemo } from 'react';
import { AccountCategory, BankAccount } from '../../types/accounting';
import { Search, ChevronDown, Check, FolderTree, X, Landmark } from 'lucide-react';
import { normalizeToEnglishDigits } from '../../utils/keyboardEngine';

function normalizePersianSearch(text: string): string {
  return normalizeToEnglishDigits(text || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/آ/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export interface SearchableOptionEntry {
  kind: 'bank' | 'account';
  id: string;
  code: string;
  title: string;
  badge: string;
  badgeTone: 'teal' | 'sky' | 'amber';
  groupTitle: string;
  account?: AccountCategory;
  bankTitle?: string;
}

interface SearchableAccountSelectProps {
  id?: string;
  accounts?: AccountCategory[];
  bankAccounts?: BankAccount[];
  selectedCode: string;
  onChange: (code: string, account?: AccountCategory, suggestedTafsili?: string) => void;
  filterLevel?: ('moein' | 'kol' | 'group')[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onEnterNext?: () => void;
  onShiftEnterPrev?: () => void;
}

export const SearchableAccountSelect: React.FC<SearchableAccountSelectProps> = ({
  id,
  accounts = [],
  bankAccounts = [],
  selectedCode,
  onChange,
  filterLevel = ['moein', 'kol'],
  placeholder = 'جستجو و انتخاب سرفصل...',
  className = '',
  disabled = false,
  onKeyDown,
  onEnterNext,
  onShiftEnterPrev,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerBtnRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const safeAccounts = useMemo(() => accounts || [], [accounts]);
  const safeBanks = useMemo(() => (bankAccounts || []).filter((b) => b.isActive !== false), [bankAccounts]);

  // Filter accounts by allowed levels
  const eligibleAccounts = useMemo(() => {
    return safeAccounts.filter((a) => filterLevel.includes(a.level));
  }, [safeAccounts, filterLevel]);

  // Find currently selected account
  const selectedAccount = useMemo(() => {
    return safeAccounts.find((a) => a.code === selectedCode);
  }, [safeAccounts, selectedCode]);

  // Build unified flat searchable list (including defined Banks/Cash/POS for 1-keystroke lookup!)
  const allEntries = useMemo<SearchableOptionEntry[]>(() => {
    const groupNameMap: Record<string, string> = {
      '1': '۱. دارایی‌های جاری',
      '2': '۲. دارایی‌های غیرجاری',
      '3': '۳. بدهی‌های جاری',
      '4': '۴. حقوق مالکانه و جاری شرکا',
      '5': '۵. درآمدها و فروش',
      '6': '۶. بهای تمام شده و خرید',
      '7': '۷. هزینه‌ها',
      '8': '۸. حساب‌های بستن و اختتامیه',
    };

    const entries: SearchableOptionEntry[] = [];

    // 1. Add defined bank/cash/POS accounts mapped to their standard Moein codes (10102 / 10101 / 10104)
    safeBanks.forEach((b) => {
      const targetCode = b.type === 'cash' ? '10101' : b.type === 'pos' ? '10104' : '10102';
      const mappedAcc = safeAccounts.find((a) => a.code === targetCode);
      entries.push({
        kind: 'bank',
        id: `bank-shortcut-${b.id}`,
        code: targetCode,
        title: b.bankName && !b.title.includes(b.bankName) ? `${b.title} (${b.bankName})` : b.title,
        badge: b.type === 'cash' ? 'صندوق' : b.type === 'pos' ? 'کارتخوان' : 'بانک',
        badgeTone: 'teal',
        groupTitle: 'حساب‌های بانکی و صندوق‌های تعریف‌شده',
        account: mappedAcc,
        bankTitle: b.title,
      });
    });

    // 2. Add Chart of Accounts entries
    eligibleAccounts.forEach((acc) => {
      const groupDigit = acc.code.charAt(0);
      entries.push({
        kind: 'account',
        id: acc.id,
        code: acc.code,
        title: acc.title,
        badge: acc.level === 'moein' ? 'معین' : 'کل',
        badgeTone: acc.level === 'moein' ? 'sky' : 'amber',
        groupTitle: groupNameMap[groupDigit] || 'سایر سرفصل‌ها',
        account: acc,
      });
    });

    return entries;
  }, [safeBanks, safeAccounts, eligibleAccounts]);

  // Smart normalized ranking: prefix match on title > word-prefix match > code prefix > substring
  const filteredEntries = useMemo(() => {
    const q = normalizePersianSearch(searchTerm);
    if (!q) return allEntries;

    const scored: Array<{ entry: SearchableOptionEntry; score: number }> = [];

    for (const entry of allEntries) {
      const normTitle = normalizePersianSearch(entry.title);
      const normCode = normalizePersianSearch(entry.code);
      const normBadge = normalizePersianSearch(entry.badge);
      const words = normTitle.split(' ');

      let score = 999;
      if (normTitle.startsWith(q)) {
        score = entry.kind === 'bank' ? 0 : 1;
      } else if (normBadge.startsWith(q)) {
        score = entry.kind === 'bank' ? 2 : 3;
      } else if (words.some((w) => w.startsWith(q))) {
        score = entry.kind === 'bank' ? 4 : 5;
      } else if (normCode.startsWith(q)) {
        score = 6;
      } else if (normTitle.includes(q)) {
        score = entry.kind === 'bank' ? 7 : 8;
      } else if (normCode.includes(q)) {
        score = 9;
      }

      if (score < 999) {
        scored.push({ entry, score });
      }
    }

    scored.sort((a, b) => a.score - b.score);
    return scored.map((s) => s.entry);
  }, [allEntries, searchTerm]);

  // Reset highlight index when filtered list changes
  useEffect(() => {
    setHighlightedIndex(0);
  }, [filteredEntries]);

  // Keep highlighted option visible when navigating with ArrowUp / ArrowDown
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-acc-idx="${highlightedIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, isOpen]);

  // Group filtered entries preserving ranked order of groups
  const groupedEntries = useMemo<Array<[string, SearchableOptionEntry[]]>>(() => {
    const map = new Map<string, SearchableOptionEntry[]>();
    filteredEntries.forEach((entry) => {
      const arr = map.get(entry.groupTitle);
      if (arr) arr.push(entry);
      else map.set(entry.groupTitle, [entry]);
    });
    return Array.from(map.entries());
  }, [filteredEntries]);

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const openDropdownWithText = (initialText = '') => {
    if (disabled) return;
    setIsOpen(true);
    setSearchTerm(initialText);
    setHighlightedIndex(0);
    setTimeout(() => {
      if (searchInputRef.current) {
        searchInputRef.current.focus();
        const len = initialText.length;
        try {
          searchInputRef.current.setSelectionRange(len, len);
        } catch {}
      }
    }, 15);
  };

  const handleSelectEntry = (entry: SearchableOptionEntry) => {
    onChange(entry.code, entry.account, entry.bankTitle);
    setIsOpen(false);
    setSearchTerm('');
    if (onEnterNext) {
      setTimeout(() => onEnterNext(), 25);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Trigger Button — Supports instant type-to-search from keyboard! */}
      <button
        ref={triggerBtnRef}
        type="button"
        id={id}
        disabled={disabled}
        onClick={() => openDropdownWithText('')}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey) {
            onKeyDown?.(e);
            return;
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (e.shiftKey) {
              onShiftEnterPrev?.();
            } else if (selectedAccount && onEnterNext && !isOpen) {
              onEnterNext();
            } else {
              openDropdownWithText('');
            }
            return;
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            openDropdownWithText('');
            return;
          }
          // Instant Type-Ahead: pressing ANY printable Persian/English letter or digit immediately opens & filters!
          if (e.key.length === 1 && !/^\s$/.test(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            openDropdownWithText(e.key);
            return;
          }
          onKeyDown?.(e);
        }}
        className={`w-full flex items-center justify-between gap-1.5 bg-white border ${
          isOpen ? 'border-[#0F5C52] ring-2 ring-[#0F5C52]/15' : 'border-slate-300 hover:border-slate-400'
        } rounded-lg px-2.5 py-1.5 text-xs text-right transition disabled:opacity-50 disabled:bg-slate-100`}
      >
        <div className="flex items-center gap-1.5 truncate flex-1">
          {selectedAccount ? (
            <>
              <span className="font-mono font-bold text-[#0F5C52] bg-[#ECF5F3] px-1.5 py-0.5 rounded text-[11px] shrink-0">
                {selectedAccount.code}
              </span>
              <span className="font-medium text-slate-800 truncate">{selectedAccount.title}</span>
              <span
                className={`text-[9px] px-1 py-0.2 rounded font-medium shrink-0 ${
                  selectedAccount.level === 'moein'
                    ? 'bg-sky-50 text-sky-700 border border-sky-100'
                    : 'bg-amber-50 text-amber-700 border border-amber-100'
                }`}
              >
                {selectedAccount.level === 'moein' ? 'معین' : 'کل'}
              </span>
            </>
          ) : (
            <span className="text-slate-400">{placeholder}</span>
          )}
        </div>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Search & List Dropdown Popover */}
      {isOpen && (
        <div className="absolute top-full right-0 left-0 mt-1 bg-white rounded-xl shadow-2xl border border-[#D8D8D0] z-50 overflow-hidden max-h-80 flex flex-col text-xs min-w-[290px]">
          {/* Live Search Input */}
          <div className="p-2 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[#0F5C52] shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              data-kb-enter="native"
              data-kb-numpad="off"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="اول اسم را بزنید (مثلاً: بانک، ملت، صندوق، فروش، ۱۰۱۰۲)..."
              className="w-full bg-transparent border-none outline-hidden text-xs text-slate-800 placeholder:text-slate-400"
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsOpen(false);
                  triggerBtnRef.current?.focus();
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  e.stopPropagation();
                  setHighlightedIndex((prev) =>
                    filteredEntries.length ? (prev < filteredEntries.length - 1 ? prev + 1 : 0) : 0
                  );
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  e.stopPropagation();
                  setHighlightedIndex((prev) =>
                    filteredEntries.length ? (prev > 0 ? prev - 1 : filteredEntries.length - 1) : 0
                  );
                } else if (e.key === 'Enter' || e.code === 'NumpadEnter') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (filteredEntries.length > 0) {
                    const chosen = filteredEntries[highlightedIndex] || filteredEntries[0];
                    handleSelectEntry(chosen);
                  }
                } else if (e.key === 'Tab') {
                  setIsOpen(false);
                }
              }}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  searchInputRef.current?.focus();
                }}
                className="p-0.5 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Accounts & Banks List grouped */}
          <div ref={listRef} className="overflow-y-auto flex-1 p-1 divide-y divide-slate-100">
            {groupedEntries.length === 0 ? (
              <div className="p-4 text-center text-slate-400 text-xs">
                سرفصل یا بانکی با این عبارت یافت نشد
              </div>
            ) : (
              groupedEntries.map(([groupTitle, entryList]) => (
                <div key={groupTitle} className="py-1">
                  <div className="px-2 py-1 text-[10px] font-bold text-slate-400 flex items-center gap-1">
                    {groupTitle.includes('بانکی') ? (
                      <Landmark className="w-3 h-3 text-[#0F5C52]" />
                    ) : (
                      <FolderTree className="w-3 h-3 text-slate-400" />
                    )}
                    <span>{groupTitle}</span>
                  </div>
                  <div className="space-y-0.5">
                    {entryList.map((entry) => {
                      const isSelected = entry.kind === 'account' && entry.code === selectedCode;
                      const globalIdx = filteredEntries.findIndex((fa) => fa.id === entry.id);
                      const isHighlighted = globalIdx === highlightedIndex;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          data-acc-idx={globalIdx}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectEntry(entry);
                          }}
                          onMouseEnter={() => {
                            if (globalIdx >= 0) setHighlightedIndex(globalIdx);
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-right transition ${
                            isHighlighted
                              ? 'bg-[#ECF5F3] text-[#0F5C52] font-bold'
                              : isSelected
                              ? 'bg-slate-100 text-slate-900 font-semibold'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate flex-1">
                            <span className="font-mono text-xs font-bold text-[#0F5C52] shrink-0">
                              {entry.code}
                            </span>
                            <span className="truncate">{entry.title}</span>
                            <span
                              className={`text-[9px] px-1 py-0.2 rounded shrink-0 ${
                                entry.badgeTone === 'teal'
                                  ? 'bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC]'
                                  : entry.badgeTone === 'sky'
                                  ? 'bg-sky-50 text-sky-700'
                                  : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {entry.badge}
                            </span>
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 text-[#0F5C52] shrink-0 mr-1" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
