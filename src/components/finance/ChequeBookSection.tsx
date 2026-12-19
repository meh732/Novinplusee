import React, { useMemo, useRef, useState } from 'react';
import {
  FileCheck2,
  CreditCard,
  Bell,
  Send,
  Settings2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Image as ImageIcon,
  Pencil,
  Trash2,
  Landmark,
  Forward,
  CheckCircle2,
  XCircle,
  RotateCcw,
  FileSpreadsheet,
  FileText,
  X,
  Download,
  Clock,
  AlertTriangle,
  Plus,
  Calculator,
  CheckSquare,
  Square,
  ListChecks,
  CornerDownLeft,
  Calendar,
  Hash,
  User,
  Filter,
} from 'lucide-react';
import { useAccounting } from '../../context/AccountingContext';
import { ChequeRecord, ChequeStatus } from '../../types/accounting';
import {
  formatCurrency,
  getCurrentShamsiDate,
  toPersianDigits,
} from '../../utils/dateUtils';
import {
  ChequeSortDirection,
  ChequeSortField,
  calculateChequesRas,
  evaluateChequeDueAlerts,
  formatSayadId,
  getChequeDueAlertInfo,
  getChequeStatusLabel,
  normalizeChequeAlertStages,
  normalizeDigitsToEn,
  sortCheques,
} from '../../utils/chequeUtils';
import {
  exportStructuredExcel,
  exportStructuredPdf,
} from '../../utils/reportExportUtils';
import { ChequeLifecycleAction } from './ChequeActionModal';
import { ChequeRasReportModal } from './ChequeRasReportModal';

interface ChequeBookSectionProps {
  /** Lock or preset scope from parent tab ('all' | 'receive' | 'payment') */
  initialScope?: 'all' | 'receive' | 'payment';
  /** Shared search text from parent view */
  searchQuery?: string;
  /** Open ChequeModal in create mode */
  onOpenNewCheque: (type: 'receive' | 'payment') => void;
  /** Open ChequeModal in edit mode */
  onEditCheque: (cheque: ChequeRecord) => void;
  /** Open ChequeActionModal for lifecycle transition */
  onChequeAction: (cheque: ChequeRecord, action: ChequeLifecycleAction) => void;
  /** Surface toast/feedback in parent */
  onFeedback: (type: 'success' | 'error', text: string) => void;
}

const STATUS_FILTERS: { id: 'all' | ChequeStatus; label: string }[] = [
  { id: 'all', label: 'همه وضعیت‌ها' },
  { id: 'pending', label: 'نزد صندوق / جاری' },
  { id: 'deposited', label: 'خوابانده در بانک' },
  { id: 'passed', label: 'وصول / پاس‌شده' },
  { id: 'endorsed', label: 'خرج‌شده' },
  { id: 'bounced', label: 'برگشت‌خورده' },
  { id: 'returned', label: 'مسترد' },
];

const BOUNCE_PRESETS = [
  'کسری موجودی حساب',
  'عدم ثبت یا تایید صیاد',
  'عدم تطابق امضا',
  'مسدودی حساب',
];

type QuickEntryMode = 'chequeNumber' | 'backNumber' | 'bank' | 'contact';

const QUICK_ENTRY_MODES: {
  id: QuickEntryMode;
  label: string;
  placeholder: string;
  dir: 'ltr' | 'rtl';
}[] = [
  {
    id: 'chequeNumber',
    label: 'شماره چک',
    placeholder: 'شماره چک را بزنید و Space بزنید (مثلاً: 885521)',
    dir: 'ltr',
  },
  {
    id: 'backNumber',
    label: 'پشت‌نمره',
    placeholder: 'پشت‌نمره چک را بزنید و Space بزنید (مثلاً: 1001)',
    dir: 'ltr',
  },
  {
    id: 'bank',
    label: 'بانک (دسته‌بندی)',
    placeholder: 'نام بانک را بزنید (مثلاً: سامان، ملت) یا از دسته‌ها سوا کنید',
    dir: 'rtl',
  },
  {
    id: 'contact',
    label: 'طرف‌حساب',
    placeholder: 'نام مشتری / طرف‌حساب را بزنید و Space یا کلیک انتخاب کنید',
    dir: 'rtl',
  },
];

export const ChequeBookSection: React.FC<ChequeBookSectionProps> = ({
  initialScope = 'all',
  searchQuery = '',
  onOpenNewCheque,
  onEditCheque,
  onChequeAction,
  onFeedback,
}) => {
  const {
    cheques,
    bankAccounts,
    contacts,
    deleteCheque,
    batchOperateCheques,
    settings,
    updateSettings,
    checkAndDispatchChequeAlerts,
  } = useAccounting();

  const [scopeFilter, setScopeFilter] = useState<'all' | 'receive' | 'payment'>(initialScope);
  const [statusFilter, setStatusFilter] = useState<'all' | ChequeStatus>('all');
  const [bankFilter, setBankFilter] = useState<string>('all');
  const [onlyDueSoon, setOnlyDueSoon] = useState<boolean>(false);

  // Sorting (Priority: ChequeNumber, DueDate, Amount, Bank, BackNumber)
  const [sortBy, setSortBy] = useState<ChequeSortField>('dueDate');
  const [sortDir, setSortDir] = useState<ChequeSortDirection>('asc');

  // Holoo-Style Multi-Select Queue & Rapid Sequential Entry (ChequeNo / BackNo / Bank / Contact)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [quickEntryMode, setQuickEntryMode] = useState<QuickEntryMode>('chequeNumber');
  const [quickEntryInput, setQuickEntryInput] = useState('');
  const [quickDropdownOpen, setQuickDropdownOpen] = useState(false);
  const [quickHighlightIdx, setQuickHighlightIdx] = useState(0);
  const [quickNavigated, setQuickNavigated] = useState(false);
  const [quickEntryFeedback, setQuickEntryFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const quickInputRef = useRef<HTMLInputElement | null>(null);
  const quickBoxRef = useRef<HTMLDivElement | null>(null);

  // Batch Operation Controls
  const activeBanksOnly = useMemo(
    () => bankAccounts.filter((b) => b.type === 'bank' && b.isActive),
    [bankAccounts]
  );
  const activeCashboxesOnly = useMemo(
    () => bankAccounts.filter((b) => b.type === 'cash' && b.isActive),
    [bankAccounts]
  );

  const [batchAction, setBatchAction] = useState<ChequeLifecycleAction>('deposit');
  const [batchBankId, setBatchBankId] = useState<string>(
    activeBanksOnly[0]?.id || bankAccounts[0]?.id || ''
  );
  const [batchPassAccountId, setBatchPassAccountId] = useState<string>(
    activeBanksOnly[0]?.id || activeCashboxesOnly[0]?.id || bankAccounts[0]?.id || ''
  );
  const [batchEndorseContactId, setBatchEndorseContactId] = useState<string>('');
  const [batchDate, setBatchDate] = useState<string>(getCurrentShamsiDate());
  const [batchReason, setBatchReason] = useState<string>('');

  // Live Ras-Giri Base Date & Modal
  const todayShamsi = getCurrentShamsiDate();
  const [rasBaseDate, setRasBaseDate] = useState<string>(todayShamsi);
  const [showRasReportModal, setShowRasReportModal] = useState(false);

  // 3-Stage Alert Settings Drawer
  const currentStages = normalizeChequeAlertStages(settings.botBackup?.chequeAlertStages);
  const [showAlertSettings, setShowAlertSettings] = useState(false);
  const [stage1Input, setStage1Input] = useState<number>(currentStages[0]);
  const [stage2Input, setStage2Input] = useState<number>(currentStages[1]);
  const [stage3Input, setStage3Input] = useState<number>(currentStages[2]);
  const [autoBotAlerts, setAutoBotAlerts] = useState<boolean>(
    settings.botBackup?.autoSendChequeAlertsToBot !== false
  );
  const [isDispatchingAlerts, setIsDispatchingAlerts] = useState(false);
  const [sendingChequeId, setSendingChequeId] = useState<string | null>(null);

  // Lightbox for Cheque Image & 2-click inline delete confirm
  const [lightboxCheque, setLightboxCheque] = useState<ChequeRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  React.useEffect(() => {
    setScopeFilter(initialScope);
  }, [initialScope]);

  // Keep selectedIds synced with existing cheques (remove deleted ones)
  React.useEffect(() => {
    const validIdSet = new Set(cheques.map((c) => c.id));
    setSelectedIds((prev) => prev.filter((id) => validIdSet.has(id)));
  }, [cheques]);

  // Keep default selected bank/cashbox synced when bankAccounts load
  React.useEffect(() => {
    if (!batchBankId && activeBanksOnly[0]?.id) {
      setBatchBankId(activeBanksOnly[0].id);
    }
    if (!batchPassAccountId && (activeBanksOnly[0]?.id || activeCashboxesOnly[0]?.id)) {
      setBatchPassAccountId(activeBanksOnly[0]?.id || activeCashboxesOnly[0]?.id || '');
    }
  }, [activeBanksOnly, activeCashboxesOnly, batchBankId, batchPassAccountId]);

  // Close live completion dropdown on outside click
  React.useEffect(() => {
    const handleOutside = (ev: MouseEvent) => {
      if (quickBoxRef.current && !quickBoxRef.current.contains(ev.target as Node)) {
        setQuickDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const selectedCheques = useMemo(() => {
    const map = new Map(cheques.map((c) => [c.id, c]));
    return selectedIds.map((id) => map.get(id)).filter((c): c is ChequeRecord => Boolean(c));
  }, [cheques, selectedIds]);

  const liveRas = useMemo(
    () => calculateChequesRas(selectedCheques, rasBaseDate),
    [selectedCheques, rasBaseDate]
  );

  // Unique bank names for bank dropdown filter
  const uniqueBanks = useMemo(() => {
    const set = new Set<string>();
    cheques.forEach((c) => {
      if (c.bankName?.trim()) set.add(c.bankName.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fa'));
  }, [cheques]);

  // Evaluate 3-stage due-date alerts
  const alertSummary = useMemo(
    () => evaluateChequeDueAlerts(cheques, todayShamsi, currentStages),
    [cheques, todayShamsi, currentStages]
  );

  // Summary breakdown across all 6 Iranian cheque statuses
  const summaryStats = useMemo(() => {
    const receivedPending = cheques.filter((c) => c.type === 'receive' && c.status === 'pending');
    const deposited = cheques.filter((c) => c.status === 'deposited');
    const issuedPending = cheques.filter((c) => c.type === 'payment' && c.status === 'pending');
    const passed = cheques.filter((c) => c.status === 'passed');
    const endorsed = cheques.filter((c) => c.status === 'endorsed');
    const bounced = cheques.filter((c) => c.status === 'bounced');

    return {
      receivedPendingCount: receivedPending.length,
      receivedPendingSum: receivedPending.reduce((s, c) => s + c.amount, 0),
      depositedCount: deposited.length,
      depositedSum: deposited.reduce((s, c) => s + c.amount, 0),
      issuedPendingCount: issuedPending.length,
      issuedPendingSum: issuedPending.reduce((s, c) => s + c.amount, 0),
      passedCount: passed.length,
      passedSum: passed.reduce((s, c) => s + c.amount, 0),
      endorsedCount: endorsed.length,
      endorsedSum: endorsed.reduce((s, c) => s + c.amount, 0),
      bouncedCount: bounced.length,
      bouncedSum: bounced.reduce((s, c) => s + c.amount, 0),
    };
  }, [cheques]);

  // Filtered + accurately sorted cheques
  const visibleCheques = useMemo(() => {
    const q = normalizeDigitsToEn(searchQuery.trim()).toLowerCase();
    const filtered = cheques.filter((chq) => {
      if (scopeFilter !== 'all' && chq.type !== scopeFilter) return false;
      if (statusFilter !== 'all' && chq.status !== statusFilter) return false;
      if (bankFilter !== 'all' && chq.bankName !== bankFilter) return false;

      if (onlyDueSoon) {
        const alert = getChequeDueAlertInfo(chq, todayShamsi, currentStages);
        if (!alert) return false;
      }

      if (q) {
        const hay = normalizeDigitsToEn(
          [
            chq.chequeNumber,
            chq.backNumber,
            chq.sayadId,
            chq.sayadNumber,
            chq.bankName,
            chq.branchName,
            chq.contactName,
            chq.drawerName,
            chq.depositedBankTitle,
            chq.endorsedToContactName,
            chq.notes,
            chq.dueDate,
            String(chq.amount),
          ]
            .filter(Boolean)
            .join(' ')
        ).toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return sortCheques(filtered, sortBy, sortDir);
  }, [
    cheques,
    scopeFilter,
    statusFilter,
    bankFilter,
    onlyDueSoon,
    searchQuery,
    sortBy,
    sortDir,
    todayShamsi,
    currentStages,
  ]);

  const visibleTotalAmount = useMemo(
    () => visibleCheques.reduce((sum, c) => sum + (Number(c.amount) || 0), 0),
    [visibleCheques]
  );

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allVisibleSelected =
    visibleCheques.length > 0 && visibleCheques.every((c) => selectedIdSet.has(c.id));

  const toggleSelectCheque = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleCheques.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...visibleCheques.map((c) => c.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  // Bank category groups for instant separation & one-click batch selection in Bank mode
  const quickBankGroups = useMemo(() => {
    const q = normalizeDigitsToEn(quickEntryInput).trim().toLowerCase();
    const map = new Map<
      string,
      { bankName: string; cheques: ChequeRecord[]; totalAmount: number; selectedCount: number }
    >();
    const sourceList = scopeFilter === 'all' ? cheques : cheques.filter((c) => c.type === scopeFilter);
    sourceList.forEach((c) => {
      const name = (c.bankName || 'نامشخص').trim();
      const entry = map.get(name) || {
        bankName: name,
        cheques: [],
        totalAmount: 0,
        selectedCount: 0,
      };
      entry.cheques.push(c);
      entry.totalAmount += Number(c.amount) || 0;
      if (selectedIdSet.has(c.id)) entry.selectedCount += 1;
      map.set(name, entry);
    });
    const list = Array.from(map.values()).sort((a, b) =>
      b.cheques.length !== a.cheques.length
        ? b.cheques.length - a.cheques.length
        : a.bankName.localeCompare(b.bankName, 'fa')
    );
    if (!q || quickEntryMode !== 'bank') return list;
    return list.filter((g) => normalizeDigitsToEn(g.bankName).toLowerCase().includes(q));
  }, [cheques, scopeFilter, selectedIdSet, quickEntryInput, quickEntryMode]);

  // Real-time completion-ranked cheque suggestions as user types
  const quickSuggestions = useMemo(() => {
    const raw = normalizeDigitsToEn(quickEntryInput).trim().toLowerCase();
    if (!raw) return [] as { cheque: ChequeRecord; rank: number; dist: number; matchedValue: string }[];

    const rawDigits = raw.replace(/\D/g, '');
    const scored: { cheque: ChequeRecord; rank: number; dist: number; matchedValue: string }[] = [];

    for (const c of cheques) {
      if (scopeFilter !== 'all' && c.type !== scopeFilter) continue;

      let primary = '';
      let secondary = '';
      if (quickEntryMode === 'chequeNumber') {
        primary = normalizeDigitsToEn(c.chequeNumber || '').trim().toLowerCase();
        secondary = normalizeDigitsToEn(c.sayadId || c.sayadNumber || '').replace(/\D/g, '');
      } else if (quickEntryMode === 'backNumber') {
        primary = normalizeDigitsToEn(c.backNumber || '').trim().toLowerCase();
      } else if (quickEntryMode === 'bank') {
        primary = normalizeDigitsToEn(c.bankName || '').trim().toLowerCase();
        secondary = normalizeDigitsToEn(c.branchName || '').trim().toLowerCase();
      } else {
        primary = normalizeDigitsToEn(c.contactName || '').trim().toLowerCase();
        secondary = normalizeDigitsToEn(c.drawerName || '').trim().toLowerCase();
      }

      if (!primary && !secondary) continue;

      let rank = 99;
      let dist = 999;

      // Split into segments (e.g. "1404/885521" -> ["1404", "885521"], "بانک سامان" -> ["بانک", "سامان"])
      const segments = primary.split(/[/\-_\s]+/).filter(Boolean);

      if (primary === raw) {
        rank = 0;
        dist = 0;
      } else if (primary.startsWith(raw)) {
        rank = 1;
        dist = primary.length - raw.length;
      } else if (segments.some((seg) => seg === raw)) {
        rank = 1;
        dist = Math.max(0, primary.length - raw.length);
      } else if (segments.some((seg) => seg.startsWith(raw))) {
        rank = 2;
        const matchedSeg = segments.find((seg) => seg.startsWith(raw)) || primary;
        dist = matchedSeg.length - raw.length;
      } else if (primary.endsWith(raw)) {
        rank = 3;
        dist = primary.length - raw.length;
      } else if (primary.includes(raw)) {
        rank = 4;
        dist = primary.indexOf(raw) + (primary.length - raw.length);
      } else if (
        quickEntryMode === 'chequeNumber' &&
        rawDigits.length >= 4 &&
        secondary.includes(rawDigits)
      ) {
        rank = 5;
        dist = secondary.indexOf(rawDigits);
      } else if (secondary && secondary.includes(raw)) {
        rank = 5;
        dist = secondary.indexOf(raw);
      }

      if (rank < 99) {
        scored.push({ cheque: c, rank, dist, matchedValue: primary || secondary });
      }
    }

    scored.sort((a, b) => {
      // 1. Best completion rank first
      if (a.rank !== b.rank) return a.rank - b.rank;
      // 2. Unselected cheques before already-selected ones so Space picks next unselected item!
      const aSel = selectedIdSet.has(a.cheque.id) ? 1 : 0;
      const bSel = selectedIdSet.has(b.cheque.id) ? 1 : 0;
      if (aSel !== bSel) return aSel - bSel;
      // 3. Active cheques (pending/deposited) prioritized over settled ones
      const aAct = a.cheque.status === 'pending' || a.cheque.status === 'deposited' ? 0 : 1;
      const bAct = b.cheque.status === 'pending' || b.cheque.status === 'deposited' ? 0 : 1;
      if (aAct !== bAct) return aAct - bAct;
      // 4. Shortest completion distance (closest match)
      if (a.dist !== b.dist) return a.dist - b.dist;
      return a.cheque.dueDate.localeCompare(b.cheque.dueDate);
    });

    return scored.slice(0, 12);
  }, [cheques, scopeFilter, quickEntryInput, quickEntryMode, selectedIdSet]);

  React.useEffect(() => {
    setQuickHighlightIdx(0);
    setQuickNavigated(false);
  }, [quickEntryInput, quickEntryMode]);

  const selectChequeFromQuick = (chq: ChequeRecord) => {
    const already = selectedIdSet.has(chq.id);
    if (already) {
      setQuickEntryFeedback({
        ok: false,
        text: `چک شماره ${chq.chequeNumber}${chq.backNumber ? ` (پشت‌نمره ${chq.backNumber})` : ''} قبلاً در لیست انتخاب‌شده وجود دارد.`,
      });
    } else {
      setSelectedIds((prev) => [...prev, chq.id]);
      setQuickEntryFeedback({
        ok: true,
        text: `چک شماره ${chq.chequeNumber}${chq.backNumber ? ` · پشت‌نمره ${chq.backNumber}` : ''} (${formatCurrency(
          chq.amount,
          settings.currency
        )} · ${chq.bankName} · سررسید ${chq.dueDate}) به لیست اضافه شد.`,
      });
    }
    setQuickEntryInput('');
    setQuickHighlightIdx(0);
    setQuickNavigated(false);
    setQuickDropdownOpen(false);
    quickInputRef.current?.focus();
  };

  const handleSelectBankGroup = (bankName: string, action: 'select' | 'filter') => {
    if (action === 'filter') {
      setBankFilter((prev) => (prev === bankName ? 'all' : bankName));
      setQuickEntryFeedback({
        ok: true,
        text:
          bankFilter === bankName
            ? 'فیلتر بانک برداشته شد و همه بانک‌ها نمایش داده می‌شوند.'
            : `جدول چک‌ها به «${bankName}» محدود شد.`,
      });
      return;
    }

    const group = quickBankGroups.find((g) => g.bankName === bankName);
    if (!group || group.cheques.length === 0) return;
    const toAdd = group.cheques.filter((c) => !selectedIdSet.has(c.id));
    if (toAdd.length === 0) {
      setQuickEntryFeedback({
        ok: false,
        text: `همه چک‌های «${bankName}» قبلاً انتخاب شده‌اند.`,
      });
      return;
    }
    setSelectedIds((prev) => [...prev, ...toAdd.map((c) => c.id)]);
    const addSum = toAdd.reduce((s, c) => s + (Number(c.amount) || 0), 0);
    setQuickEntryFeedback({
      ok: true,
      text: `${toPersianDigits(toAdd.length)} فقره چک «${bankName}» (${formatCurrency(
        addSum,
        settings.currency
      )}) به لیست انتخاب‌شده اضافه شد.`,
    });
    setQuickEntryInput('');
    setQuickDropdownOpen(false);
    quickInputRef.current?.focus();
  };

  const handleQuickInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const trimmed = quickEntryInput.trim();

    if (e.key === 'ArrowDown' && quickSuggestions.length > 0) {
      e.preventDefault();
      setQuickDropdownOpen(true);
      setQuickNavigated(true);
      setQuickHighlightIdx((prev) => (prev + 1) % quickSuggestions.length);
      return;
    }

    if (e.key === 'ArrowUp' && quickSuggestions.length > 0) {
      e.preventDefault();
      setQuickDropdownOpen(true);
      setQuickNavigated(true);
      setQuickHighlightIdx((prev) => (prev - 1 + quickSuggestions.length) % quickSuggestions.length);
      return;
    }

    if (e.key === 'Escape') {
      setQuickDropdownOpen(false);
      return;
    }

    // Space key instant selection of the top/highlighted completion match!
    if ((e.key === ' ' || e.code === 'Space') && trimmed.length > 0 && quickSuggestions.length > 0) {
      const isTextMode = quickEntryMode === 'bank' || quickEntryMode === 'contact';
      let allowSpaceTyping = false;

      // In Persian text modes (bank/contact), allow typing space if user hasn't arrow-navigated
      // AND adding a space still matches an existing bank/contact name (e.g. "بانک " -> "بانک سامان")
      if (isTextMode && !quickNavigated) {
        const withSpace = `${normalizeDigitsToEn(trimmed).toLowerCase()} `;
        const matchesWithSpace = cheques.some((c) => {
          const val =
            quickEntryMode === 'bank'
              ? normalizeDigitsToEn(c.bankName || '').toLowerCase()
              : normalizeDigitsToEn(c.contactName || '').toLowerCase();
          return val.includes(withSpace);
        });
        if (matchesWithSpace) {
          allowSpaceTyping = true;
        }
      }

      if (!allowSpaceTyping) {
        e.preventDefault();
        const safeIdx = Math.min(quickHighlightIdx, quickSuggestions.length - 1);
        const target = quickSuggestions[safeIdx];
        if (target) {
          selectChequeFromQuick(target.cheque);
        }
        return;
      }
    }
  };

  // Holoo-Style Rapid Sequential Queueing (Enter selects active suggestion or parses multi-paste!)
  const handleQuickNumberSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = normalizeDigitsToEn(quickEntryInput).trim();
    if (!raw) return;

    // If user typed a single query and live suggestions matched, pick the highlighted match directly!
    const hasBatchDelimiters = /[,،;\n]/.test(raw) || (quickEntryMode !== 'bank' && quickEntryMode !== 'contact' && /\s+/.test(raw));
    if (!hasBatchDelimiters && quickSuggestions.length > 0) {
      const safeIdx = Math.min(quickHighlightIdx, quickSuggestions.length - 1);
      selectChequeFromQuick(quickSuggestions[safeIdx].cheque);
      return;
    }

    // Support pasting multiple cheque numbers / back numbers separated by space, comma, newline
    const tokens = raw
      .split(/[\s,،;\n]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const added: ChequeRecord[] = [];
    const alreadyIn: string[] = [];
    const notFound: string[] = [];

    for (const token of tokens) {
      const tokenLower = token.toLowerCase();
      let match = cheques.find((c) => {
        const num = normalizeDigitsToEn(c.chequeNumber).trim().toLowerCase();
        const back = normalizeDigitsToEn(c.backNumber || '').trim().toLowerCase();
        const sayad = normalizeDigitsToEn(c.sayadId || c.sayadNumber || '').replace(/\D/g, '');
        const tokenDigits = token.replace(/\D/g, '');
        if (quickEntryMode === 'backNumber') return back === tokenLower;
        return num === tokenLower || (back && back === tokenLower) || (tokenDigits.length >= 6 && sayad === tokenDigits);
      });

      if (!match && quickEntryMode === 'chequeNumber') {
        const suffixMatches = cheques.filter((c) =>
          normalizeDigitsToEn(c.chequeNumber).trim().toLowerCase().endsWith(tokenLower)
        );
        if (suffixMatches.length === 1) {
          match = suffixMatches[0];
        } else if (suffixMatches.length > 1) {
          const activeOnly = suffixMatches.filter(
            (c) => c.status === 'pending' || c.status === 'deposited'
          );
          if (activeOnly.length === 1) match = activeOnly[0];
        }
      }

      if (!match) {
        notFound.push(token);
      } else if (selectedIds.includes(match.id) || added.some((a) => a.id === match!.id)) {
        alreadyIn.push(match.chequeNumber);
      } else {
        added.push(match);
      }
    }

    if (added.length > 0) {
      setSelectedIds((prev) => [...prev, ...added.map((c) => c.id)]);
      const addedSum = added.reduce((s, c) => s + c.amount, 0);
      setQuickEntryFeedback({
        ok: true,
        text:
          added.length === 1
            ? `چک شماره ${added[0].chequeNumber}${added[0].backNumber ? ` · پشت‌نمره ${added[0].backNumber}` : ''} (${formatCurrency(added[0].amount, settings.currency)} · سررسید ${added[0].dueDate}) به لیست اضافه شد.`
            : `${toPersianDigits(added.length)} فقره چک (${formatCurrency(addedSum, settings.currency)}) به لیست اضافه شد.${
                notFound.length > 0 ? ` | یافت‌نشده: ${notFound.join('، ')}` : ''
              }`,
      });
      setQuickEntryInput('');
      setQuickDropdownOpen(false);
    } else if (alreadyIn.length > 0 && notFound.length === 0) {
      setQuickEntryFeedback({
        ok: false,
        text: `چک شماره ${alreadyIn.join('، ')} قبلاً در لیست انتخاب‌شده وجود دارد.`,
      });
      setQuickEntryInput('');
      setQuickDropdownOpen(false);
    } else {
      setQuickEntryFeedback({
        ok: false,
        text: `چکی مطابق «${notFound.join('، ')}» در دفتر چک یافت نشد.`,
      });
    }

    quickInputRef.current?.focus();
  };

  // Execute Atomic Batch Action on All Selected Cheques
  const handleExecuteBatchAction = () => {
    if (selectedIds.length === 0) {
      onFeedback('error', 'ابتدا یک یا چند چک را با وارد کردن شماره چک یا تیک‌زدن انتخاب کنید.');
      return;
    }

    if (batchAction === 'deposit' && !batchBankId) {
      onFeedback('error', 'حساب بانکی مقصد برای خواباندن چک‌ها را انتخاب کنید.');
      return;
    }
    if (batchAction === 'pass' && !batchPassAccountId) {
      onFeedback('error', 'بانک یا صندوق مقصد برای وصول/پاس چک‌ها را انتخاب کنید.');
      return;
    }
    if (batchAction === 'endorse' && !batchEndorseContactId) {
      onFeedback('error', 'طرف‌حساب گیرنده برای خرج گروهی چک‌ها را انتخاب کنید.');
      return;
    }

    const res = batchOperateCheques({
      chequeIds: selectedIds,
      action: batchAction,
      date: batchDate,
      bankAccountId: batchAction === 'deposit' ? batchBankId : batchAction === 'pass' ? batchPassAccountId : undefined,
      targetContactId: batchAction === 'endorse' ? batchEndorseContactId : undefined,
      reason: batchReason.trim() || undefined,
    });

    if (res.successCount === 0) {
      onFeedback(
        'error',
        res.skippedReasons[0] || 'هیچ‌یک از چک‌های انتخاب‌شده واجد شرایط این عملیات نبودند.'
      );
      return;
    }

    const actionLabels: Record<ChequeLifecycleAction, string> = {
      deposit: 'به حساب بانکی خوابانده شد',
      pass: 'وصول/پاس شد و سند بانک/صندوق صادر گردید',
      endorse: 'به طرف‌حساب انتخابی خرج شد',
      bounce: 'به سرفصل ثبت اولیه طرف‌حساب برگشت خورد',
      return: 'به طرف‌حساب مسترد شد',
    };

    const summaryText = `${toPersianDigits(res.successCount)} فقره چک (${formatCurrency(
      res.totalProcessedAmount,
      settings.currency
    )}) با موفقیت ${actionLabels[batchAction]}.${
      res.skippedCount > 0 ? ` (${toPersianDigits(res.skippedCount)} مورد غیرمجاز رد شد)` : ''
    }`;

    onFeedback('success', summaryText);
    setBatchReason('');
    // Remove processed cheques from selection queue, keep any skipped ones visible if needed
    const processedSet = new Set(res.processedNumbers);
    setSelectedIds((prev) =>
      prev.filter((id) => {
        const c = cheques.find((item) => item.id === id);
        return c ? !processedSet.has(c.chequeNumber) : false;
      })
    );
  };

  const handleSortClick = (field: ChequeSortField) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'amount' ? 'desc' : 'asc');
    }
  };

  const handleSaveAlertSettings = () => {
    const normalized = normalizeChequeAlertStages([stage1Input, stage2Input, stage3Input]);
    setStage1Input(normalized[0]);
    setStage2Input(normalized[1]);
    setStage3Input(normalized[2]);

    updateSettings({
      botBackup: {
        enabled: settings.botBackup?.enabled ?? false,
        intervalHours: settings.botBackup?.intervalHours ?? 6,
        telegramEnabled: settings.botBackup?.telegramEnabled ?? false,
        telegramBotToken: settings.botBackup?.telegramBotToken ?? '',
        telegramAdminChatIds: settings.botBackup?.telegramAdminChatIds ?? '',
        baleEnabled: settings.botBackup?.baleEnabled ?? false,
        baleBotToken: settings.botBackup?.baleBotToken ?? '',
        baleAdminChatIds: settings.botBackup?.baleAdminChatIds ?? '',
        ...settings.botBackup,
        autoSendChequeAlertsToBot: autoBotAlerts,
        chequeAlertStages: normalized,
      },
    });
    setShowAlertSettings(false);
    onFeedback(
      'success',
      `بازه هشدار سه‌مرحله‌ای سررسید چک ذخیره شد (${toPersianDigits(normalized[0])} روز، ${toPersianDigits(
        normalized[1]
      )} روز و ${normalized[2] === 0 ? 'روز سررسید' : `${toPersianDigits(normalized[2])} روز`} مانده).`
    );
  };

  const handleRunDueAlerts = async (forceSendToBot: boolean) => {
    setIsDispatchingAlerts(true);
    try {
      const res = await checkAndDispatchChequeAlerts({
        forceSendToBot,
        manualTrigger: true,
      });
      onFeedback(res.triggeredCount > 0 || !forceSendToBot ? 'success' : 'error', res.message);
    } finally {
      setIsDispatchingAlerts(false);
    }
  };

  const handleSendSingleChequeReminder = async (chequeId: string) => {
    setSendingChequeId(chequeId);
    try {
      const res = await checkAndDispatchChequeAlerts({
        specificChequeId: chequeId,
        forceSendToBot: true,
        manualTrigger: true,
      });
      onFeedback('success', res.message);
    } finally {
      setSendingChequeId(null);
    }
  };

  const handleExportExcel = () => {
    const targetList = selectedCheques.length > 0 ? selectedCheques : visibleCheques;
    const targetSum = targetList.reduce((s, c) => s + (Number(c.amount) || 0), 0);
    exportStructuredExcel(`دفتر_چک_${todayShamsi.replace(/\//g, '-')}`, [
      {
        sheetName: 'دفتر چک کامل',
        companyName: settings.companyName,
        reportTitle:
          selectedCheques.length > 0
            ? 'گزارش چک‌های انتخاب‌شده دفتر چک'
            : 'گزارش کامل دفتر چک (دریافتی و صادره کارفرما)',
        subtitle: `تاریخ گزارش: ${todayShamsi}`,
        metaPairs: [
          { label: 'تعداد چک‌ها', value: targetList.length },
          { label: 'جمع مبالغ', value: formatCurrency(targetSum, settings.currency) },
        ],
        columns: [
          { header: 'شماره چک', key: 'chequeNumber', align: 'center', width: 16 },
          { header: `مبلغ (${settings.currency})`, key: 'amount', align: 'left', format: 'number', width: 18 },
          { header: 'تاریخ سررسید', key: 'dueDate', align: 'center', width: 14 },
          { header: 'طرف‌حساب', key: 'contact', width: 22 },
          { header: 'بانک و شعبه', key: 'bank', width: 20 },
          { header: 'پشت‌نمره', key: 'backNumber', align: 'center', width: 12 },
          { header: 'شناسه صیاد', key: 'sayad', align: 'center', width: 22 },
          { header: 'نوع چک', key: 'typeLabel', width: 16 },
          { header: 'وضعیت', key: 'status', width: 22 },
          { header: 'جزئیات وضعیت / مقصد', key: 'details', width: 26 },
        ],
        rows: targetList.map((c) => ({
          chequeNumber: c.chequeNumber,
          amount: c.amount,
          dueDate: c.dueDate,
          contact: c.contactName,
          bank: `${c.bankName}${c.branchName ? ` (${c.branchName})` : ''}`,
          backNumber: c.backNumber || '-',
          sayad: formatSayadId(c.sayadId || c.sayadNumber) || '-',
          typeLabel: c.type === 'receive' ? 'چک دریافتی' : 'چک صادره کارفرما',
          status: getChequeStatusLabel(c.status, c.type),
          details:
            c.status === 'deposited'
              ? `خوابانده در ${c.depositedBankTitle || '-'} (${c.depositedDate || ''})`
              : c.status === 'endorsed'
              ? `خرج به ${c.endorsedToContactName || '-'} (${c.endorsedDate || ''})`
              : c.status === 'passed'
              ? `وصول در ${c.passedBankTitle || '-'} (${c.passedDate || ''})`
              : c.status === 'bounced'
              ? `علت: ${c.bounceReason || 'برگشتی'}`
              : c.notes || '-',
        })),
        totalsRow: {
          chequeNumber: `${targetList.length} فقره`,
          amount: targetSum,
          dueDate: 'جمع کل',
        },
      },
    ]);
  };

  const handleExportPdf = () => {
    const targetList = selectedCheques.length > 0 ? selectedCheques : visibleCheques;
    const targetSum = targetList.reduce((s, c) => s + (Number(c.amount) || 0), 0);
    exportStructuredPdf({
      companyName: settings.companyName,
      reportTitle:
        selectedCheques.length > 0
          ? 'گزارش چک‌های انتخاب‌شده دفتر چک'
          : 'گزارش دفتر چک کامل (دریافتی و صادره کارفرما)',
      subtitle: `تاریخ گزارش: ${todayShamsi}`,
      landscape: true,
      metaPairs: [
        { label: 'تعداد رکورد', value: toPersianDigits(targetList.length) },
        { label: 'جمع مبالغ', value: formatCurrency(targetSum, settings.currency) },
      ],
      columns: [
        { header: 'شماره چک', key: 'chequeNumber', align: 'center' },
        { header: `مبلغ (${settings.currency})`, key: 'amount', align: 'left', format: 'number' },
        { header: 'سررسید', key: 'dueDate', align: 'center' },
        { header: 'طرف‌حساب', key: 'contact' },
        { header: 'بانک', key: 'bank' },
        { header: 'پشت‌نمره', key: 'backNumber', align: 'center' },
        { header: 'نوع', key: 'typeLabel' },
        { header: 'وضعیت', key: 'status' },
      ],
      rows: targetList.map((c) => ({
        chequeNumber: c.chequeNumber,
        amount: c.amount,
        dueDate: c.dueDate,
        contact: c.contactName,
        bank: c.bankName,
        backNumber: c.backNumber || '-',
        typeLabel: c.type === 'receive' ? 'دریافتی' : 'صادره کارفرما',
        status: getChequeStatusLabel(c.status, c.type),
      })),
      totalsRow: {
        chequeNumber: `${toPersianDigits(targetList.length)} فقره`,
        amount: targetSum,
        dueDate: 'جمع کل',
      },
    });
  };

  const botConfigured = Boolean(
    settings.botBackup &&
      ((settings.botBackup.telegramEnabled &&
        settings.botBackup.telegramBotToken?.trim() &&
        settings.botBackup.telegramAdminChatIds?.trim()) ||
        (settings.botBackup.baleEnabled &&
          settings.botBackup.baleBotToken?.trim() &&
          settings.botBackup.baleAdminChatIds?.trim()))
  );

  const renderStatusText = (chq: ChequeRecord) => {
    const label = getChequeStatusLabel(chq.status, chq.type);
    const toneClass =
      chq.status === 'passed'
        ? 'text-[#16A34A]'
        : chq.status === 'deposited'
        ? 'text-[#1D4ED8]'
        : chq.status === 'endorsed'
        ? 'text-[#7E22CE]'
        : chq.status === 'bounced'
        ? 'text-[#DC2626]'
        : chq.status === 'returned'
        ? 'text-[#6B7280]'
        : 'text-[#B45309]';

    return (
      <div className="space-y-0.5">
        <div className={`text-xs font-semibold ${toneClass}`}>{label}</div>
        {chq.status === 'deposited' && chq.depositedBankTitle && (
          <div className="text-[11px] text-[#5C5C57] truncate max-w-[160px]">
            نزد: {chq.depositedBankTitle}
          </div>
        )}
        {chq.status === 'endorsed' && chq.endorsedToContactName && (
          <div className="text-[11px] text-[#6B21A8] truncate max-w-[160px]">
            به: {chq.endorsedToContactName}
          </div>
        )}
        {chq.status === 'passed' && chq.passedBankTitle && (
          <div className="text-[11px] text-[#5C5C57] truncate max-w-[160px]">
            {chq.passedBankTitle} · {chq.passedDate}
          </div>
        )}
        {chq.status === 'bounced' && (
          <div className="text-[11px] text-[#B91C1C] truncate max-w-[170px]">
            {chq.bounceReason || 'برگشتی'}
            {chq.sourceAccountCode ? ` (سرفصل ${chq.sourceAccountCode})` : ''}
          </div>
        )}
      </div>
    );
  };

  const renderStageProgress = (chq: ChequeRecord) => {
    const sent = chq.sentReminderStages || [];
    const s1Done = sent.includes('stage1');
    const s2Done = sent.includes('stage2');
    const s3Done = sent.includes('stage3') || sent.includes('overdue');
    return (
      <div
        className="inline-flex items-center gap-1 text-[10px] tabular-nums text-[#8A8A82]"
        title={`مراحل ارسال‌شده هشدار سررسید (${toPersianDigits(currentStages[0])} / ${toPersianDigits(
          currentStages[1]
        )} / ${currentStages[2] === 0 ? 'روز سررسید' : toPersianDigits(currentStages[2])})`}
      >
        <span className={s1Done ? 'text-[#0F5C52] font-bold' : ''}>م۱</span>
        <span>·</span>
        <span className={s2Done ? 'text-[#B45309] font-bold' : ''}>م۲</span>
        <span>·</span>
        <span className={s3Done ? 'text-[#DC2626] font-bold' : ''}>م۳</span>
      </div>
    );
  };

  const renderSortIcon = (field: ChequeSortField) => {
    if (sortBy !== field) return <ArrowUpDown className="w-3 h-3 text-[#A1A19A]" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[#0F5C52]" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#0F5C52]" />
    );
  };

  return (
    <div className="space-y-3">
      {/* 1. Compact 6-Status Summary Strip */}
      <section className="bg-white border border-[#E5E5DF] rounded-xl grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#ECECE6] overflow-hidden">
        <button
          type="button"
          onClick={() => {
            setScopeFilter('receive');
            setStatusFilter('pending');
            setOnlyDueSoon(false);
          }}
          className="p-2.5 sm:p-3 text-right hover:bg-[#FBFBF9] transition"
        >
          <div className="text-[11px] text-[#5C5C57]">دریافتی نزد صندوق</div>
          <div className="text-sm font-bold text-[#0F5C52] tabular-nums mt-0.5 truncate">
            {formatCurrency(summaryStats.receivedPendingSum, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] tabular-nums">
            {toPersianDigits(summaryStats.receivedPendingCount)} فقره
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setScopeFilter('receive');
            setStatusFilter('deposited');
            setOnlyDueSoon(false);
          }}
          className="p-2.5 sm:p-3 text-right hover:bg-[#FBFBF9] transition"
        >
          <div className="text-[11px] text-[#5C5C57]">خوابانده در بانک</div>
          <div className="text-sm font-bold text-[#1D4ED8] tabular-nums mt-0.5 truncate">
            {formatCurrency(summaryStats.depositedSum, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] tabular-nums">
            {toPersianDigits(summaryStats.depositedCount)} فقره · ۱۰۲۰۲
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setScopeFilter('payment');
            setStatusFilter('pending');
            setOnlyDueSoon(false);
          }}
          className="p-2.5 sm:p-3 text-right hover:bg-[#FBFBF9] transition"
        >
          <div className="text-[11px] text-[#5C5C57]">صادره کارفرما (جاری)</div>
          <div className="text-sm font-bold text-[#B45309] tabular-nums mt-0.5 truncate">
            {formatCurrency(summaryStats.issuedPendingSum, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] tabular-nums">
            {toPersianDigits(summaryStats.issuedPendingCount)} فقره · ۳۰۲۰۱
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setScopeFilter('all');
            setStatusFilter('passed');
            setOnlyDueSoon(false);
          }}
          className="p-2.5 sm:p-3 text-right hover:bg-[#FBFBF9] transition"
        >
          <div className="text-[11px] text-[#5C5C57]">وصول / پاس‌شده</div>
          <div className="text-sm font-bold text-[#16A34A] tabular-nums mt-0.5 truncate">
            {formatCurrency(summaryStats.passedSum, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] tabular-nums">
            {toPersianDigits(summaryStats.passedCount)} فقره
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setScopeFilter('receive');
            setStatusFilter('endorsed');
            setOnlyDueSoon(false);
          }}
          className="p-2.5 sm:p-3 text-right hover:bg-[#FBFBF9] transition"
        >
          <div className="text-[11px] text-[#5C5C57]">خرج‌شده به غیر</div>
          <div className="text-sm font-bold text-[#7E22CE] tabular-nums mt-0.5 truncate">
            {formatCurrency(summaryStats.endorsedSum, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] tabular-nums">
            {toPersianDigits(summaryStats.endorsedCount)} فقره
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setScopeFilter('all');
            setStatusFilter('bounced');
            setOnlyDueSoon(false);
          }}
          className="p-2.5 sm:p-3 text-right hover:bg-[#FBFBF9] transition"
        >
          <div className="text-[11px] text-[#5C5C57]">برگشت‌خورده</div>
          <div className="text-sm font-bold text-[#DC2626] tabular-nums mt-0.5 truncate">
            {formatCurrency(summaryStats.bouncedSum, settings.currency)}
          </div>
          <div className="text-[11px] text-[#8A8A82] tabular-nums">
            {toPersianDigits(summaryStats.bouncedCount)} فقره
          </div>
        </button>
      </section>

      {/* 2. Holoo-Style Rapid Batch Operations & Live Ras-Giri Workbench */}
      <section className="bg-white border border-[#E5E5DF] rounded-xl">
        {/* Top Row: Instant Auto-Complete + Space-to-Select + Mode Switcher (ChequeNo / BackNo / Bank / Contact) */}
        <div className="p-3 bg-[#FBFBF9] border-b border-[#ECECE6] rounded-t-xl space-y-2.5">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#E9F4F2] text-[#0F5C52] flex items-center justify-center shrink-0">
                <ListChecks className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs sm:text-sm font-bold text-[#171717]">
                  میز عملیات گروهی چک‌ها و رأس‌گیری (انتخاب فوری با Space)
                </h2>
                <p className="text-[11px] text-[#5C5C57] truncate">
                  {quickEntryMode === 'chequeNumber'
                    ? 'شماره چک را تایپ کنید تا درجا تکمیل شود، سپس با کلید Space یا Enter انتخاب کنید'
                    : quickEntryMode === 'backNumber'
                    ? 'پشت‌نمره چک را تایپ کنید تا درجا نمایش داده شود، سپس با کلید Space یا Enter انتخاب کنید'
                    : quickEntryMode === 'bank'
                    ? 'نام بانک را بزنید یا روی دسته‌های بانک زیر کلیک کنید تا چک‌های همان بانک سوا یا انتخاب شوند'
                    : 'نام طرف‌حساب را تایپ کنید و چک‌های مرتبط را با Space یا کلیک انتخاب کنید'}
                </p>
              </div>
            </div>

            {/* Mode Switcher: Cheque Number / Back Number / Bank / Contact */}
            <div className="inline-flex items-center gap-0.5 bg-[#EFEFEA] p-0.5 rounded-lg self-start xl:self-auto overflow-x-auto max-w-full shrink-0">
              {QUICK_ENTRY_MODES.map((m) => {
                const active = quickEntryMode === m.id;
                const Icon =
                  m.id === 'chequeNumber'
                    ? FileCheck2
                    : m.id === 'backNumber'
                    ? Hash
                    : m.id === 'bank'
                    ? Landmark
                    : User;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setQuickEntryMode(m.id);
                      setQuickEntryInput('');
                      setQuickHighlightIdx(0);
                      setQuickNavigated(false);
                      setQuickDropdownOpen(false);
                      quickInputRef.current?.focus();
                    }}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] flex items-center gap-1 whitespace-nowrap transition ${
                      active
                        ? 'bg-white text-[#0F5C52] font-bold shadow-2xs'
                        : 'text-[#5C5C57] hover:text-[#171717]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search Input + Live Ranked Completion Dropdown */}
          <div ref={quickBoxRef} className="relative">
            <form
              onSubmit={handleQuickNumberSubmit}
              className="flex items-center gap-1.5 w-full"
            >
              <div className="relative flex-1">
                <input
                  ref={quickInputRef}
                  type="text"
                  data-kb-enter="native"
                  data-kb-numpad="off"
                  dir={
                    quickEntryInput
                      ? QUICK_ENTRY_MODES.find((m) => m.id === quickEntryMode)?.dir || 'ltr'
                      : 'rtl'
                  }
                  value={quickEntryInput}
                  onFocus={() => {
                    if (quickEntryInput.trim()) setQuickDropdownOpen(true);
                  }}
                  onChange={(e) => {
                    setQuickEntryInput(e.target.value);
                    setQuickDropdownOpen(true);
                  }}
                  onKeyDown={handleQuickInputKeyDown}
                  autoComplete="off"
                  placeholder={
                    QUICK_ENTRY_MODES.find((m) => m.id === quickEntryMode)?.placeholder ||
                    'شماره چک را وارد کنید...'
                  }
                  className={`w-full px-3 py-2.5 bg-white border border-[#DCDBD4] focus:border-[#0F5C52] rounded-lg text-xs sm:text-sm font-bold focus:outline-none tabular-nums ${
                    quickEntryInput &&
                    (quickEntryMode === 'chequeNumber' || quickEntryMode === 'backNumber')
                      ? 'font-mono text-left'
                      : 'text-right'
                  }`}
                />
                {quickEntryInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickEntryInput('');
                      setQuickDropdownOpen(false);
                      quickInputRef.current?.focus();
                    }}
                    className={`absolute top-1/2 -translate-y-1/2 p-1 text-[#8A8A82] hover:text-[#171717] ${
                      quickEntryMode === 'chequeNumber' || quickEntryMode === 'backNumber'
                        ? 'right-2'
                        : 'left-2'
                    }`}
                    title="پاک کردن"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="px-3.5 py-2.5 bg-[#0F5C52] hover:bg-[#0B473F] text-white rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition"
              >
                <CornerDownLeft className="w-3.5 h-3.5" />
                <span>افزودن</span>
              </button>
            </form>

            {/* Instant Live Completion Suggestions Dropdown */}
            {quickDropdownOpen && quickEntryInput.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#C6E2DC] rounded-xl shadow-xl overflow-hidden">
                <div className="px-3 py-1.5 bg-[#F4F8F7] border-b border-[#E5E5DF] flex items-center justify-between gap-2 text-[10.5px] text-[#5C5C57]">
                  <span>
                    {quickSuggestions.length > 0
                      ? `${toPersianDigits(quickSuggestions.length)} چک منطبق (به ترتیب نزدیک‌ترین تکمیل)`
                      : 'چکی با این مشخصات یافت نشد'}
                  </span>
                  {quickSuggestions.length > 0 && (
                    <span className="hidden sm:inline font-semibold text-[#0F5C52]">
                      کلید Space یا Enter = انتخاب ردیف هایلایت‌شده · کلید ↑↓ = جابجایی
                    </span>
                  )}
                </div>

                {quickSuggestions.length > 0 ? (
                  <div className="max-h-64 overflow-y-auto divide-y divide-[#F1F1EC]">
                    {quickSuggestions.map((item, idx) => {
                      const c = item.cheque;
                      const isHighlighted = idx === Math.min(quickHighlightIdx, quickSuggestions.length - 1);
                      const isAlreadySelected = selectedIdSet.has(c.id);
                      const isRec = c.type === 'receive';

                      return (
                        <button
                          key={c.id}
                          type="button"
                          onMouseEnter={() => setQuickHighlightIdx(idx)}
                          onMouseDown={(ev) => {
                            ev.preventDefault();
                            selectChequeFromQuick(c);
                          }}
                          className={`w-full px-3 py-2 text-right flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 transition ${
                            isHighlighted
                              ? 'bg-[#ECF5F3] border-r-3 border-[#0F5C52]'
                              : 'hover:bg-[#FBFBF9]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            <span className="font-mono font-extrabold text-xs sm:text-sm text-[#171717] tabular-nums">
                              {c.chequeNumber}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#F4F4F0] border border-[#E5E5DF] text-[10.5px] font-mono font-bold text-[#0F5C52] tabular-nums">
                              پشت‌نمره: {c.backNumber || '—'}
                            </span>
                            <span
                              className={`text-[10.5px] font-semibold ${
                                isRec ? 'text-[#0F5C52]' : 'text-[#B45309]'
                              }`}
                            >
                              {isRec ? 'دریافتی' : 'صادره'}
                            </span>
                            <span className="text-[11px] text-[#2E2E2B] font-medium truncate max-w-[180px]">
                              {c.contactName}
                            </span>
                            <span className="text-[11px] text-[#5C5C57] truncate">
                              · {c.bankName}
                            </span>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0 mr-auto sm:mr-0">
                            <span className="font-mono font-bold text-xs text-[#171717] tabular-nums">
                              {formatCurrency(c.amount, settings.currency)}
                            </span>
                            <span className="font-mono text-[11px] font-semibold text-[#0F5C52] tabular-nums">
                              {c.dueDate}
                            </span>
                            {isAlreadySelected ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#E9F4F2] text-[#0F5C52] text-[10px] font-bold">
                                انتخاب‌شده ✓
                              </span>
                            ) : isHighlighted ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#0F5C52] text-white text-[10px] font-bold">
                                Space ␣
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-3 py-4 text-center text-xs text-[#8A8A82]">
                    چکی با مقدار «{quickEntryInput}» در حالت {QUICK_ENTRY_MODES.find((m) => m.id === quickEntryMode)?.label} پیدا نشد.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bank Mode: Instant Bank Categorization & Separation Strip */}
          {quickEntryMode === 'bank' && quickBankGroups.length > 0 && (
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C5C57]">
                <span className="font-semibold flex items-center gap-1">
                  <Landmark className="w-3.5 h-3.5 text-[#0F5C52]" />
                  <span>دسته‌بندی فوری بر اساس بانک (سوا کردن در جدول یا انتخاب گروهی):</span>
                </span>
                {bankFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setBankFilter('all')}
                    className="text-[#0F5C52] font-semibold hover:underline"
                  >
                    نمایش همه بانک‌ها
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {quickBankGroups.map((grp) => {
                  const isFiltered = bankFilter === grp.bankName;
                  return (
                    <div
                      key={grp.bankName}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] tabular-nums transition ${
                        isFiltered
                          ? 'bg-[#ECF5F3] border-[#0F5C52] text-[#0F5C52]'
                          : 'bg-white border-[#E5E5DF] text-[#171717]'
                      }`}
                    >
                      <span className="font-bold">{grp.bankName}</span>
                      <span className="text-[#8A8A82]">({toPersianDigits(grp.cheques.length)} فقره)</span>
                      <span className="font-mono font-semibold text-[#0F5C52]">
                        {formatCurrency(grp.totalAmount, settings.currency)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSelectBankGroup(grp.bankName, 'select')}
                        className="px-1.5 py-0.5 rounded bg-[#0F5C52] hover:bg-[#0B473F] text-white text-[10px] font-semibold transition"
                        title={`انتخاب همه چک‌های ${grp.bankName} برای عملیات گروهی`}
                      >
                        انتخاب همه
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectBankGroup(grp.bankName, 'filter')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition flex items-center gap-0.5 ${
                          isFiltered
                            ? 'bg-[#171717] text-white border-[#171717]'
                            : 'bg-[#F7F7F5] text-[#5C5C57] border-[#DCDBD4] hover:border-[#0F5C52]'
                        }`}
                        title="سوا کردن جدول به این بانک"
                      >
                        <Filter className="w-2.5 h-2.5" />
                        <span>{isFiltered ? 'سوا شده' : 'سوا کن'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {quickEntryFeedback && (
            <div
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-between gap-2 ${
                quickEntryFeedback.ok
                  ? 'bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC]'
                  : 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
              }`}
            >
              <span>{quickEntryFeedback.text}</span>
              <button
                type="button"
                onClick={() => setQuickEntryFeedback(null)}
                className="p-0.5 hover:opacity-70"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Selected Cheques Queue + Live Ras Calculator + One-Click Batch Actions */}
        {selectedCheques.length > 0 ? (
          <div className="p-3 space-y-3 bg-white">
            {/* Selected Queue Summary + Live Ras Bar */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 p-2.5 bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums">
                <div>
                  <span className="text-[#5C5C57]">انتخاب‌شده: </span>
                  <strong className="text-[#171717]">
                    {toPersianDigits(liveRas.count)} فقره
                  </strong>
                </div>
                <span className="text-[#D4D4CC] hidden sm:inline">|</span>
                <div>
                  <span className="text-[#5C5C57]">جمع مبلغ: </span>
                  <strong className="text-[#0F5C52] text-sm">
                    {formatCurrency(liveRas.totalAmount, settings.currency)}
                  </strong>
                </div>
                <span className="text-[#D4D4CC] hidden sm:inline">|</span>
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#5C5C57]" />
                  <span className="text-[#5C5C57]">مبدا رأس:</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={rasBaseDate}
                    onChange={(e) => setRasBaseDate(e.target.value)}
                    className="w-24 px-1.5 py-0.5 bg-white border border-[#DCDBD4] focus:border-[#0F5C52] rounded text-[11px] font-mono font-bold text-center focus:outline-none"
                  />
                </div>
                <span className="text-[#D4D4CC] hidden sm:inline">|</span>
                <div>
                  <span className="text-[#5C5C57]">رأس چک: </span>
                  <strong className="font-mono text-[#0F5C52]">
                    {liveRas.isValidBaseDate ? liveRas.rasDateShamsi : 'نامعتبر'}
                  </strong>
                  {liveRas.isValidBaseDate && (
                    <span className="text-[#B45309] font-semibold mr-1">
                      ({toPersianDigits(liveRas.weightedAverageDays.toFixed(1))} روز)
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowRasReportModal(true)}
                  className="px-3 py-1.5 bg-[#171717] hover:bg-black text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>گزارش انتخاب‌شده‌ها و رأس چک (PDF / اکسل)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-2.5 py-1.5 bg-white hover:bg-[#FEF2F2] hover:text-[#DC2626] border border-[#DCDBD4] rounded-lg text-xs font-medium text-[#5C5C57] whitespace-nowrap transition"
                >
                  پاک‌کردن لیست
                </button>
              </div>
            </div>

            {/* Clean Ledger-Style Selected Cheques List (Desktop Table + Mobile/Android Cards) */}
            {(() => {
              const rasDaysById = new Map(liveRas.rows.map((r) => [r.cheque.id, r.daysFromBase]));
              return (
                <div className="border border-[#E5E5DF] rounded-xl overflow-hidden bg-white">
                  {/* Mobile & Android Clean Card List */}
                  <div className="lg:hidden divide-y divide-[#ECECE6] max-h-80 overflow-y-auto">
                    {selectedCheques.map((chq, idx) => {
                      const isRec = chq.type === 'receive';
                      const sayadFormatted = formatSayadId(chq.sayadId || chq.sayadNumber);
                      const daysFromBase = rasDaysById.get(chq.id);
                      return (
                        <div key={chq.id} className="p-3 bg-white hover:bg-[#FBFBF9] space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#F4F4F0] text-[#5C5C57] text-[10.5px] font-bold tabular-nums shrink-0 mt-0.5">
                                {toPersianDigits(idx + 1)}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {isRec ? (
                                    <FileCheck2 className="w-3.5 h-3.5 text-[#0F5C52] shrink-0" />
                                  ) : (
                                    <CreditCard className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                                  )}
                                  <span className="font-mono font-extrabold text-xs text-[#171717] tabular-nums">
                                    {chq.chequeNumber}
                                  </span>
                                  <span
                                    className={`text-[10px] font-semibold ${
                                      isRec ? 'text-[#0F5C52]' : 'text-[#B45309]'
                                    }`}
                                  >
                                    · {isRec ? 'دریافتی' : 'صادره'}
                                  </span>
                                  {chq.backNumber && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#ECF5F3] border border-[#C6E2DC] font-mono text-[10px] font-extrabold text-[#0F5C52] tabular-nums">
                                      پشت‌نمره {chq.backNumber}
                                    </span>
                                  )}
                                </div>
                                {sayadFormatted && (
                                  <div className="text-[10px] text-[#8A8A82] font-mono tabular-nums mt-0.5">
                                    <span dir="ltr">صیاد {sayadFormatted}</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-start gap-1.5 shrink-0">
                              <div className="text-left">
                                <div className="font-mono font-extrabold text-xs text-[#171717] tabular-nums">
                                  {formatCurrency(chq.amount, settings.currency)}
                                </div>
                                <div className="font-mono text-[11px] font-semibold text-[#0F5C52] tabular-nums">
                                  {chq.dueDate}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleSelectCheque(chq.id)}
                                className="p-1.5 text-[#8A8A82] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg transition"
                                title="حذف از لیست انتخاب‌شده"
                                aria-label={`حذف چک ${chq.chequeNumber} از لیست`}
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C5C57] pt-0.5 border-t border-[#F4F4F0]">
                            <div className="truncate">
                              <span className="font-semibold text-[#171717]">{chq.contactName}</span>
                              <span className="mx-1 text-[#C7C7BF]">·</span>
                              <span>
                                {chq.bankName}
                                {chq.branchName ? ` (${chq.branchName})` : ''}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {liveRas.isValidBaseDate && typeof daysFromBase === 'number' && (
                                <span
                                  className={`text-[10px] font-semibold tabular-nums ${
                                    daysFromBase < 0
                                      ? 'text-[#DC2626]'
                                      : daysFromBase === 0
                                      ? 'text-[#B45309]'
                                      : 'text-[#5C5C57]'
                                  }`}
                                >
                                  {daysFromBase === 0
                                    ? 'هم‌روز مبدا'
                                    : daysFromBase > 0
                                    ? `+${toPersianDigits(daysFromBase)} روز`
                                    : `${toPersianDigits(Math.abs(daysFromBase))} روز قبل`}
                                </span>
                              )}
                              <span className="text-[10.5px] font-semibold text-[#0F5C52]">
                                {getChequeStatusLabel(chq.status, chq.type)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div className="px-3 py-2 bg-[#F7F7F5] flex items-center justify-between gap-2 text-xs font-bold tabular-nums">
                      <span className="text-[#171717]">
                        جمع لیست ({toPersianDigits(liveRas.count)} فقره)
                      </span>
                      <span className="font-mono text-[#0F5C52]">
                        {formatCurrency(liveRas.totalAmount, settings.currency)}
                      </span>
                    </div>
                  </div>

                  {/* Desktop Structured Table (Matches Main Cheque Ledger Below) */}
                  <div className="hidden lg:block max-h-72 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-[#F7F7F5] text-[#5C5C57] font-semibold border-b border-[#E5E5DF] sticky top-0 z-10">
                        <tr>
                          <th className="py-2 px-2.5 text-center w-10">ردیف</th>
                          <th className="py-2 px-3">شماره چک</th>
                          <th className="py-2 px-2.5 text-center">پشت‌نمره</th>
                          <th className="py-2 px-3 text-left">مبلغ ({settings.currency})</th>
                          <th className="py-2 px-3">تاریخ سررسید</th>
                          <th className="py-2 px-3">طرف‌حساب و بانک</th>
                          <th className="py-2 px-3">وضعیت چک</th>
                          <th className="py-2 px-2.5 text-center w-14">حذف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEFEA]">
                        {selectedCheques.map((chq, idx) => {
                          const isRec = chq.type === 'receive';
                          const sayadFormatted = formatSayadId(chq.sayadId || chq.sayadNumber);
                          const daysFromBase = rasDaysById.get(chq.id);
                          return (
                            <tr key={chq.id} className="hover:bg-[#FBFBF9] transition">
                              <td className="py-2 px-2.5 text-center text-[#5C5C57] font-mono tabular-nums">
                                {toPersianDigits(idx + 1)}
                              </td>

                              <td className="py-2 px-3 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  {isRec ? (
                                    <FileCheck2 className="w-3.5 h-3.5 text-[#0F5C52] shrink-0" />
                                  ) : (
                                    <CreditCard className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                                  )}
                                  <span className="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-[#171717]">
                                    {chq.chequeNumber}
                                  </span>
                                  <span
                                    className={`text-[10.5px] font-semibold ${
                                      isRec ? 'text-[#0F5C52]' : 'text-[#B45309]'
                                    }`}
                                  >
                                    · {isRec ? 'دریافتی' : 'صادره'}
                                  </span>
                                </div>
                                {sayadFormatted && (
                                  <div className="text-[10.5px] text-[#8A8A82] font-mono tabular-nums mt-0.5">
                                    <span dir="ltr">صیاد {sayadFormatted}</span>
                                  </div>
                                )}
                              </td>

                              <td className="py-2 px-2.5 whitespace-nowrap text-center">
                                {chq.backNumber ? (
                                  <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-[#ECF5F3] border border-[#C6E2DC] font-mono text-xs font-extrabold text-[#0F5C52] tabular-nums">
                                    {chq.backNumber}
                                  </span>
                                ) : (
                                  <span className="text-[#A1A19A]">—</span>
                                )}
                              </td>

                              <td className="py-2 px-3 whitespace-nowrap text-left">
                                <span className="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-[#171717]">
                                  {formatCurrency(chq.amount, settings.currency)}
                                </span>
                              </td>

                              <td className="py-2 px-3 whitespace-nowrap">
                                <div className="font-mono font-bold text-xs text-[#0F5C52] tabular-nums">
                                  {chq.dueDate}
                                </div>
                                {liveRas.isValidBaseDate && typeof daysFromBase === 'number' && (
                                  <div
                                    className={`text-[10.5px] font-medium tabular-nums mt-0.5 ${
                                      daysFromBase < 0
                                        ? 'text-[#DC2626]'
                                        : daysFromBase === 0
                                        ? 'text-[#B45309]'
                                        : 'text-[#5C5C57]'
                                    }`}
                                  >
                                    {daysFromBase === 0
                                      ? 'هم‌روز مبدا رأس'
                                      : daysFromBase > 0
                                      ? `+${toPersianDigits(daysFromBase)} روز از مبدا`
                                      : `${toPersianDigits(Math.abs(daysFromBase))} روز قبل از مبدا`}
                                  </div>
                                )}
                              </td>

                              <td className="py-2 px-3">
                                <div className="font-semibold text-[#171717] truncate max-w-[200px]">
                                  {chq.contactName}
                                </div>
                                <div className="text-[11px] text-[#5C5C57] truncate max-w-[200px]">
                                  {chq.bankName}
                                  {chq.branchName ? ` · ${chq.branchName}` : ''}
                                </div>
                              </td>

                              <td className="py-2 px-3 whitespace-nowrap">
                                {renderStatusText(chq)}
                              </td>

                              <td className="py-2 px-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => toggleSelectCheque(chq.id)}
                                  className="p-1.5 text-[#8A8A82] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg transition inline-flex items-center justify-center"
                                  title="حذف از لیست انتخاب‌شده"
                                  aria-label={`حذف چک ${chq.chequeNumber} از لیست`}
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-[#F7F7F5] border-t border-[#E5E5DF] text-xs font-bold tabular-nums">
                        <tr>
                          <td colSpan={3} className="py-2 px-3 text-[#171717]">
                            جمع لیست انتخابی ({toPersianDigits(liveRas.count)} فقره چک)
                          </td>
                          <td className="py-2 px-3 text-left font-mono text-[#0F5C52]">
                            {formatCurrency(liveRas.totalAmount, settings.currency)}
                          </td>
                          <td colSpan={4} className="py-2 px-3 text-[#5C5C57] font-medium">
                            {liveRas.isValidBaseDate ? (
                              <>
                                رأس چک‌ها:{' '}
                                <strong className="font-mono text-[#0F5C52]">
                                  {liveRas.rasDateShamsi}
                                </strong>{' '}
                                <span className="text-[#B45309]">
                                  ({toPersianDigits(liveRas.weightedAverageDays.toFixed(1))} روز از مبدا{' '}
                                  {rasBaseDate})
                                </span>
                              </>
                            ) : (
                              'تاریخ مبدا رأس را معتبر وارد کنید'
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* Holoo-Style Batch Action Tabs & Inline Execution Controls */}
            <div className="border-t border-[#ECECE6] pt-3 space-y-2.5">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    {
                      id: 'deposit',
                      label: 'خواباندن به بانک',
                      icon: Landmark,
                      activeCls: 'bg-[#1D4ED8] text-white',
                    },
                    {
                      id: 'pass',
                      label: 'وصول / پاس (بانک یا صندوق)',
                      icon: CheckCircle2,
                      activeCls: 'bg-[#0F5C52] text-white',
                    },
                    {
                      id: 'bounce',
                      label: 'برگشت به طرف‌حساب (سرفصل خودکار)',
                      icon: XCircle,
                      activeCls: 'bg-[#DC2626] text-white',
                    },
                    {
                      id: 'endorse',
                      label: 'خرج گروهی به طرف‌حساب',
                      icon: Forward,
                      activeCls: 'bg-[#7E22CE] text-white',
                    },
                    {
                      id: 'return',
                      label: 'استرداد لاشه',
                      icon: RotateCcw,
                      activeCls: 'bg-[#2E2E2B] text-white',
                    },
                  ] as const
                ).map((act) => {
                  const Icon = act.icon;
                  const active = batchAction === act.id;
                  return (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => setBatchAction(act.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                        active
                          ? act.activeCls
                          : 'bg-[#F4F4F0] text-[#40403C] hover:bg-[#E9E9E2]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{act.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 items-end bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl p-2.5">
                {/* Target Bank for Deposit */}
                {batchAction === 'deposit' && (
                  <div className="lg:col-span-5">
                    <label className="block text-[11px] font-semibold text-[#5C5C57] mb-1">
                      خواباندن چک‌ها به کدام حساب بانکی؟ (سرفصل ۱۰۲۰۲)
                    </label>
                    <select
                      value={batchBankId}
                      onChange={(e) => setBatchBankId(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-[#DCDBD4] rounded-lg text-xs text-[#171717] focus:border-[#0F5C52] focus:outline-none"
                    >
                      <option value="">-- انتخاب حساب بانکی --</option>
                      {activeBanksOnly.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.title} {b.bankName ? `(${b.bankName})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Target Bank OR Cashbox for Pass */}
                {batchAction === 'pass' && (
                  <div className="lg:col-span-5">
                    <label className="block text-[11px] font-semibold text-[#5C5C57] mb-1">
                      وصول / پاس کردن به کدام بانک (۱۰۱۰۲) یا صندوق (۱۰۱۰۱)؟
                    </label>
                    <select
                      value={batchPassAccountId}
                      onChange={(e) => setBatchPassAccountId(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-[#DCDBD4] rounded-lg text-xs text-[#171717] focus:border-[#0F5C52] focus:outline-none"
                    >
                      <option value="">-- انتخاب بانک یا صندوق --</option>
                      {activeBanksOnly.length > 0 && (
                        <optgroup label="حساب‌های بانکی (۱۰۱۰۲)">
                          {activeBanksOnly.map((b) => (
                            <option key={b.id} value={b.id}>
                              بانک: {b.title} {b.bankName ? `(${b.bankName})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {activeCashboxesOnly.length > 0 && (
                        <optgroup label="صندوق‌ها و تنخواه (۱۰۱۰۱)">
                          {activeCashboxesOnly.map((c) => (
                            <option key={c.id} value={c.id}>
                              صندوق: {c.title}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                )}

                {/* Target Contact for Endorse */}
                {batchAction === 'endorse' && (
                  <div className="lg:col-span-5">
                    <label className="block text-[11px] font-semibold text-[#5C5C57] mb-1">
                      خرج کردن چک‌های انتخاب‌شده در وجه کدام طرف‌حساب؟
                    </label>
                    <select
                      value={batchEndorseContactId}
                      onChange={(e) => setBatchEndorseContactId(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-[#DCDBD4] rounded-lg text-xs text-[#171717] focus:border-[#0F5C52] focus:outline-none"
                    >
                      <option value="">-- انتخاب تامین‌کننده یا طرف‌حساب --</option>
                      {contacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} {c.companyName ? `(${c.companyName})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Reason / Automatic Origin Reversal Note for Bounce */}
                {batchAction === 'bounce' && (
                  <div className="lg:col-span-5 space-y-1">
                    <label className="block text-[11px] font-semibold text-[#B91C1C]">
                      علت برگشت (هر چک اتوماتیک به سرفصل دریافت اولیه خودش برمی‌گردد)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={batchReason}
                        onChange={(e) => setBatchReason(e.target.value)}
                        placeholder="مثلاً کسری موجودی یا عدم تایید صیاد..."
                        className="flex-1 px-2.5 py-2 bg-white border border-[#DCDBD4] rounded-lg text-xs text-[#171717] focus:border-[#DC2626] focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {BOUNCE_PRESETS.map((pr) => (
                        <button
                          key={pr}
                          type="button"
                          onClick={() => setBatchReason(pr)}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-[#E5E5DF] hover:border-[#FCA5A5] text-[#5C5C57] hover:text-[#B91C1C] transition"
                        >
                          {pr}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Return Note */}
                {batchAction === 'return' && (
                  <div className="lg:col-span-5 text-[11px] text-[#5C5C57] leading-relaxed py-1">
                    لاشه چک‌های انتخاب‌شده مسترد شده و سند هر چک به‌صورت خودکار دقیقاً در همان سرفصل دریافت اولیه ابطال/معکوس می‌شود.
                  </div>
                )}

                {/* Operation Date */}
                <div className="lg:col-span-3">
                  <label className="block text-[11px] font-semibold text-[#5C5C57] mb-1">
                    تاریخ عملیات (شمسی)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={batchDate}
                    onChange={(e) => setBatchDate(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white border border-[#DCDBD4] rounded-lg text-xs font-mono font-bold tabular-nums text-center focus:border-[#0F5C52] focus:outline-none"
                  />
                </div>

                {/* Execute Button */}
                <div className="lg:col-span-4">
                  <button
                    type="button"
                    onClick={handleExecuteBatchAction}
                    className={`w-full py-2 px-3 rounded-lg text-xs font-bold text-white transition whitespace-nowrap ${
                      batchAction === 'deposit'
                        ? 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                        : batchAction === 'pass'
                        ? 'bg-[#0F5C52] hover:bg-[#0B473F]'
                        : batchAction === 'bounce'
                        ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                        : batchAction === 'endorse'
                        ? 'bg-[#7E22CE] hover:bg-[#6B21A8]'
                        : 'bg-[#2E2E2B] hover:bg-[#171717]'
                    }`}
                  >
                    اجرای عملیات روی {toPersianDigits(selectedCheques.length)} فقره چک
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="px-3 py-2 text-[11px] text-[#5C5C57] flex flex-wrap items-center justify-between gap-2">
            <span>
              هنوز چکی انتخاب نشده است — شماره چک را در کادر بالا بزنید یا ردیف‌های مورد نظر را در لیست پایین تیک بزنید.
            </span>
            {visibleCheques.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="text-[#0F5C52] font-semibold hover:underline whitespace-nowrap"
              >
                انتخاب همه {toPersianDigits(visibleCheques.length)} چک نمایش‌داده‌شده
              </button>
            )}
          </div>
        )}
      </section>

      {/* 3. Compact 3-Stage Due-Date Alert Bar */}
      <section className="bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl p-3 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                alertSummary.overdueCount > 0 || alertSummary.stage3Count > 0
                  ? 'bg-[#FEF2F2] text-[#DC2626]'
                  : alertSummary.allAlerts.length > 0
                  ? 'bg-[#FEF3C7] text-[#B45309]'
                  : 'bg-[#E9F4F2] text-[#0F5C52]'
              }`}
            >
              {alertSummary.overdueCount > 0 ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <Bell className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#171717] flex flex-wrap items-center gap-x-2">
                <span>هشدار ۳ مرحله‌ای سررسید چک‌ها</span>
                <span className="text-[11px] font-normal text-[#5C5C57] tabular-nums">
                  ({toPersianDigits(currentStages[0])} روز · {toPersianDigits(currentStages[1])} روز ·{' '}
                  {currentStages[2] === 0 ? 'روز سررسید' : `${toPersianDigits(currentStages[2])} روز`})
                </span>
              </div>
              <div className="text-[11px] text-[#5C5C57] mt-0.5 flex flex-wrap items-center gap-x-2 tabular-nums">
                {alertSummary.allAlerts.length === 0 ? (
                  <span>چکی نزدیک سررسید نیست</span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setOnlyDueSoon((prev) => !prev)}
                      className="font-semibold text-[#0F5C52] hover:underline"
                    >
                      {onlyDueSoon
                        ? 'نمایش همه چک‌ها'
                        : `فیلتر ${toPersianDigits(alertSummary.allAlerts.length)} چک در بازه هشدار`}
                    </button>
                    {alertSummary.overdueCount > 0 && (
                      <span className="text-[#DC2626] font-semibold">
                        · {toPersianDigits(alertSummary.overdueCount)} معوقه
                      </span>
                    )}
                    {alertSummary.stage3Count > 0 && (
                      <span className="text-[#DC2626]">
                        · {toPersianDigits(alertSummary.stage3Count)} مرحله ۳
                      </span>
                    )}
                  </>
                )}
                <span className="text-[#8A8A82]">
                  · ربات: {botConfigured ? 'متصل' : 'غیرفعال'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAlertSettings((prev) => !prev)}
              className="px-2.5 py-1.5 rounded-lg border border-[#DCDBD4] bg-white hover:bg-[#F2F2EE] text-xs font-medium text-[#2E2E2B] flex items-center gap-1 whitespace-nowrap transition"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#5C5C57]" />
              <span>تنظیم بازه‌ها</span>
            </button>

            <button
              type="button"
              disabled={isDispatchingAlerts}
              onClick={() => void handleRunDueAlerts(false)}
              className="px-2.5 py-1.5 rounded-lg border border-[#0F5C52] bg-[#E9F4F2] hover:bg-[#D5EBE7] text-xs font-semibold text-[#0F5C52] flex items-center gap-1 whitespace-nowrap transition disabled:opacity-50"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>
                بررسی جدید
                {alertSummary.unsentAlerts.length > 0
                  ? ` (${toPersianDigits(alertSummary.unsentAlerts.length)})`
                  : ''}
              </span>
            </button>

            <button
              type="button"
              disabled={isDispatchingAlerts || alertSummary.allAlerts.length === 0}
              onClick={() => void handleRunDueAlerts(true)}
              className="px-2.5 py-1.5 rounded-lg bg-[#0F5C52] hover:bg-[#0B473F] text-white text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isDispatchingAlerts ? 'ارسال...' : 'ارسال به ربات'}</span>
            </button>
          </div>
        </div>

        {showAlertSettings && (
          <div className="pt-2.5 border-t border-[#E5E5DF] grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-[#5C5C57] mb-1">مرحله ۱ (روز)</label>
              <input
                type="number"
                min={2}
                max={90}
                value={stage1Input}
                onChange={(e) => setStage1Input(Number(e.target.value))}
                className="ledger-input !py-1.5 !text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5C5C57] mb-1">مرحله ۲ (روز)</label>
              <input
                type="number"
                min={1}
                max={60}
                value={stage2Input}
                onChange={(e) => setStage2Input(Number(e.target.value))}
                className="ledger-input !py-1.5 !text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5C5C57] mb-1">مرحله ۳ (۰ = سررسید)</label>
              <input
                type="number"
                min={0}
                max={30}
                value={stage3Input}
                onChange={(e) => setStage3Input(Number(e.target.value))}
                className="ledger-input !py-1.5 !text-xs tabular-nums"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs text-[#2E2E2B] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoBotAlerts}
                  onChange={(e) => setAutoBotAlerts(e.target.checked)}
                  className="rounded border-[#DCDBD4] text-[#0F5C52]"
                />
                <span>خودکار به ربات</span>
              </label>
              <button
                type="button"
                onClick={handleSaveAlertSettings}
                className="px-3 py-1.5 bg-[#171717] hover:bg-black text-white rounded-lg text-xs font-semibold whitespace-nowrap transition"
              >
                ذخیره
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 4. Cheque Ledger Main Table (Priority: Cheque Number -> Amount -> Due Date) */}
      <section className="bg-white border border-[#E5E5DF] rounded-xl overflow-hidden">
        {/* Filter, Sort & Export Toolbar */}
        <div className="p-3 border-b border-[#ECECE6] bg-[#FBFBF9] space-y-2">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 bg-[#EFEFEA] p-0.5 rounded-lg">
                {[
                  { id: 'all', label: `همه (${toPersianDigits(cheques.length)})` },
                  {
                    id: 'receive',
                    label: `دریافتی (${toPersianDigits(
                      cheques.filter((c) => c.type === 'receive').length
                    )})`,
                  },
                  {
                    id: 'payment',
                    label: `صادره کارفرما (${toPersianDigits(
                      cheques.filter((c) => c.type === 'payment').length
                    )})`,
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setScopeFilter(opt.id as 'all' | 'receive' | 'payment')}
                    className={`px-2.5 py-1 rounded-md text-xs whitespace-nowrap transition tabular-nums ${
                      scopeFilter === opt.id
                        ? 'bg-white text-[#171717] font-semibold shadow-2xs'
                        : 'text-[#5C5C57] hover:text-[#171717]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <select
                value={bankFilter}
                onChange={(e) => setBankFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-[#DCDBD4] rounded-lg text-xs text-[#2E2E2B] focus:border-[#0F5C52] focus:outline-none"
              >
                <option value="all">همه بانک‌ها</option>
                {uniqueBanks.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-0.5 bg-white border border-[#DCDBD4] rounded-lg p-0.5 text-xs overflow-x-auto">
                <span className="text-[11px] text-[#8A8A82] px-1.5 whitespace-nowrap">مرتب‌سازی:</span>
                {(
                  [
                    { id: 'chequeNumber', label: 'شماره چک' },
                    { id: 'dueDate', label: 'سررسید' },
                    { id: 'amount', label: 'مبلغ' },
                    { id: 'bank', label: 'بانک' },
                    { id: 'backNumber', label: 'پشت‌نمره' },
                  ] as { id: ChequeSortField; label: string }[]
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSortClick(s.id)}
                    className={`px-2 py-1 rounded-md text-xs flex items-center gap-1 whitespace-nowrap transition ${
                      sortBy === s.id
                        ? 'bg-[#E9F4F2] text-[#0F5C52] font-semibold'
                        : 'text-[#5C5C57] hover:bg-[#F4F4F0]'
                    }`}
                  >
                    <span>{s.label}</span>
                    {renderSortIcon(s.id)}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportExcel}
                disabled={visibleCheques.length === 0}
                className="px-2.5 py-1.5 bg-white hover:bg-[#F2F2EE] border border-[#DCDBD4] rounded-lg text-xs font-medium text-[#2E2E2B] flex items-center gap-1 whitespace-nowrap transition disabled:opacity-40"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F5C52]" />
                <span>اکسل</span>
              </button>

              <button
                type="button"
                onClick={handleExportPdf}
                disabled={visibleCheques.length === 0}
                className="px-2.5 py-1.5 bg-white hover:bg-[#F2F2EE] border border-[#DCDBD4] rounded-lg text-xs font-medium text-[#2E2E2B] flex items-center gap-1 whitespace-nowrap transition disabled:opacity-40"
              >
                <FileText className="w-3.5 h-3.5 text-[#B45309]" />
                <span>PDF</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenNewCheque('receive')}
                className="px-2.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B473F] text-white rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>چک دریافتی</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenNewCheque('payment')}
                className="px-2.5 py-1.5 bg-[#B45309] hover:bg-[#92400E] text-white rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>چک صادره</span>
              </button>
            </div>
          </div>

          {/* 6-Status Filter Row */}
          <div className="flex items-center justify-between gap-2 pt-1 overflow-x-auto scrollbar-none">
            <div className="flex items-center gap-1">
              {STATUS_FILTERS.map((sf) => (
                <button
                  key={sf.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(sf.id);
                    setOnlyDueSoon(false);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap transition ${
                    statusFilter === sf.id && !onlyDueSoon
                      ? 'bg-[#171717] text-white font-medium'
                      : 'text-[#5C5C57] hover:bg-[#EFEFEA]'
                  }`}
                >
                  {sf.label}
                </button>
              ))}
            </div>
            <div className="text-[11px] text-[#5C5C57] whitespace-nowrap shrink-0 tabular-nums">
              {toPersianDigits(visibleCheques.length)} فقره · جمع:{' '}
              <strong className="text-[#171717]">
                {formatCurrency(visibleTotalAmount, settings.currency)}
              </strong>
            </div>
          </div>
        </div>

        {/* Empty State */}
        {visibleCheques.length === 0 ? (
          <div className="p-8 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-xl bg-[#F4F4F0] text-[#5C5C57] mx-auto flex items-center justify-center">
              <FileCheck2 className="w-5 h-5" />
            </div>
            <div className="font-semibold text-sm text-[#171717]">
              چکی مطابق فیلترهای انتخابی یافت نشد
            </div>
            <p className="text-xs text-[#5C5C57] max-w-md mx-auto">
              چک دریافتی از مشتری یا چک صادره کارفرما را ثبت کنید تا در عملیات گروهی و رأس‌گیری نمایش داده شود.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenNewCheque('receive')}
                className="px-3.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B473F] text-white text-xs font-semibold rounded-lg transition"
              >
                ثبت چک دریافتی
              </button>
              <button
                type="button"
                onClick={() => onOpenNewCheque('payment')}
                className="px-3.5 py-1.5 bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-semibold rounded-lg transition"
              >
                ثبت چک صادره کارفرما
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Mobile View: Priority = Cheque Number + Amount + Due Date First! */}
            <div className="lg:hidden divide-y divide-[#ECECE6]">
              {/* Mobile Select All Bar */}
              <div className="px-3.5 py-2 bg-[#F7F7F5] flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={toggleSelectAllVisible}
                  className="flex items-center gap-2 font-semibold text-[#171717]"
                >
                  {allVisibleSelected ? (
                    <CheckSquare className="w-4 h-4 text-[#0F5C52]" />
                  ) : (
                    <Square className="w-4 h-4 text-[#8A8A82]" />
                  )}
                  <span>
                    {allVisibleSelected ? 'لغو انتخاب همه' : 'انتخاب همه برای عملیات گروهی / رأس'}
                  </span>
                </button>
                {selectedIds.length > 0 && (
                  <span className="font-bold text-[#0F5C52] tabular-nums">
                    {toPersianDigits(selectedIds.length)} انتخاب‌شده
                  </span>
                )}
              </div>

              {visibleCheques.map((chq) => {
                const isRec = chq.type === 'receive';
                const canDeposit = isRec && chq.status === 'pending';
                const canEndorse = isRec && chq.status === 'pending';
                const canPass =
                  (isRec && (chq.status === 'pending' || chq.status === 'deposited')) ||
                  (!isRec && chq.status === 'pending');
                const canBounce =
                  canPass || (isRec && chq.status === 'endorsed');
                const canReturn = canPass;
                const alertInfo = getChequeDueAlertInfo(chq, todayShamsi, currentStages);
                const sayadFormatted = formatSayadId(chq.sayadId || chq.sayadNumber);
                const isConfirmingDel = confirmDeleteId === chq.id;
                const isSelected = selectedIdSet.has(chq.id);

                return (
                  <div
                    key={chq.id}
                    className={`p-3 space-y-2 transition ${
                      isSelected ? 'bg-[#ECF5F3]/50' : 'bg-white'
                    }`}
                  >
                    {/* Top Priority Row: Checkbox + Cheque Number | Amount + Due Date */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleSelectCheque(chq.id)}
                          className="mt-0.5 p-0.5 text-[#5C5C57] shrink-0"
                          aria-label={`انتخاب چک ${chq.chequeNumber}`}
                        >
                          {isSelected ? (
                            <CheckSquare className="w-5 h-5 text-[#0F5C52]" />
                          ) : (
                            <Square className="w-5 h-5 text-[#A1A19A]" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-base font-extrabold font-mono tabular-nums text-[#171717]">
                              {chq.chequeNumber}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#ECF5F3] border border-[#C6E2DC] text-[10.5px] font-mono font-bold text-[#0F5C52] tabular-nums">
                              پشت‌نمره: {chq.backNumber || '—'}
                            </span>
                            <span
                              className={`text-[10.5px] font-semibold ${
                                isRec ? 'text-[#0F5C52]' : 'text-[#B45309]'
                              }`}
                            >
                              {isRec ? 'دریافتی' : 'صادره'}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-[#2E2E2B] truncate mt-0.5">
                            {chq.contactName} · <span className="font-normal text-[#5C5C57]">{chq.bankName}</span>
                          </div>
                          {sayadFormatted && (
                            <div className="text-[10.5px] text-[#8A8A82] font-mono tabular-nums" dir="ltr">
                              صیاد: {sayadFormatted}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="text-left shrink-0">
                        <div className="text-sm sm:text-base font-extrabold font-mono text-[#171717] tabular-nums">
                          {formatCurrency(chq.amount, settings.currency)}
                        </div>
                        <div className="text-xs font-mono font-bold text-[#0F5C52] tabular-nums mt-0.5">
                          {chq.dueDate}
                        </div>
                        {alertInfo && (
                          <div
                            className={`text-[10px] font-semibold mt-0.5 ${
                              alertInfo.urgency === 'critical' || alertInfo.urgency === 'high'
                                ? 'text-[#DC2626]'
                                : alertInfo.urgency === 'medium'
                                ? 'text-[#B45309]'
                                : 'text-[#0F5C52]'
                            }`}
                          >
                            {alertInfo.countdownText}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Status + Image */}
                    <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-[#F4F4F0]">
                      <div>{renderStatusText(chq)}</div>
                      <div className="flex items-center gap-2">
                        {(chq.status === 'pending' || chq.status === 'deposited') &&
                          renderStageProgress(chq)}
                        {chq.imageDataUrl && (
                          <button
                            type="button"
                            onClick={() => setLightboxCheque(chq)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5C52]"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>تصویر</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Mobile Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1">
                        {canDeposit && (
                          <button
                            type="button"
                            onClick={() => onChequeAction(chq, 'deposit')}
                            className="px-2 py-1 text-[11px] font-semibold text-[#1D4ED8] bg-[#EBF4FF] rounded-lg"
                          >
                            خواباندن
                          </button>
                        )}
                        {canPass && (
                          <button
                            type="button"
                            onClick={() => onChequeAction(chq, 'pass')}
                            className="px-2 py-1 text-[11px] font-semibold text-[#0F5C52] bg-[#E9F4F2] rounded-lg"
                          >
                            {isRec ? 'وصول / صندوق' : 'پاس شدن'}
                          </button>
                        )}
                        {canEndorse && (
                          <button
                            type="button"
                            onClick={() => onChequeAction(chq, 'endorse')}
                            className="px-2 py-1 text-[11px] font-semibold text-[#7E22CE] bg-[#F3E8FF] rounded-lg"
                          >
                            خرج چک
                          </button>
                        )}
                        {canBounce && (
                          <button
                            type="button"
                            onClick={() => onChequeAction(chq, 'bounce')}
                            className="px-2 py-1 text-[11px] font-semibold text-[#DC2626] bg-[#FEF2F2] rounded-lg"
                          >
                            برگشت
                          </button>
                        )}
                        {canReturn && (
                          <button
                            type="button"
                            onClick={() => onChequeAction(chq, 'return')}
                            className="px-2 py-1 text-[11px] font-medium text-[#5C5C57] bg-[#F4F4F0] rounded-lg"
                          >
                            استرداد
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {(chq.status === 'pending' || chq.status === 'deposited') && (
                          <button
                            type="button"
                            disabled={sendingChequeId === chq.id}
                            onClick={() => void handleSendSingleChequeReminder(chq.id)}
                            className="p-1.5 text-[#5C5C57] hover:text-[#0F5C52] rounded-lg"
                            title="ارسال فوری هشدار"
                          >
                            <Bell className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditCheque(chq)}
                          className="p-1.5 text-[#5C5C57] hover:text-[#171717] rounded-lg"
                          title="ویرایش چک"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {isConfirmingDel ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                deleteCheque(chq.id);
                                setConfirmDeleteId(null);
                                onFeedback('success', `چک شماره ${chq.chequeNumber} حذف شد.`);
                              }}
                              className="px-2 py-1 bg-[#DC2626] text-white text-[11px] font-semibold rounded-lg"
                            >
                              حذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 bg-[#EFEFEA] text-[#5C5C57] text-[11px] rounded-lg"
                            >
                              لغو
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(chq.id)}
                            className="p-1.5 text-[#8A8A82] hover:text-[#DC2626] rounded-lg"
                            title="حذف چک"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop High-Density Table — PRIORITY ORDER: Checkbox | Cheque Number | Amount | Due Date | Contact & Bank | Status | Actions */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#F7F7F5] text-[#5C5C57] font-semibold border-b border-[#E5E5DF]">
                  <tr>
                    <th className="py-2.5 px-2.5 text-center w-10">
                      <button
                        type="button"
                        onClick={toggleSelectAllVisible}
                        className="inline-flex items-center justify-center text-[#5C5C57] hover:text-[#0F5C52]"
                        title="انتخاب / لغو انتخاب همه چک‌های لیست"
                      >
                        {allVisibleSelected ? (
                          <CheckSquare className="w-4 h-4 text-[#0F5C52]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => handleSortClick('chequeNumber')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] transition"
                      >
                        <span>شماره چک</span>
                        {renderSortIcon('chequeNumber')}
                      </button>
                    </th>
                    <th className="py-2.5 px-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleSortClick('backNumber')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] transition"
                      >
                        <span>پشت‌نمره</span>
                        {renderSortIcon('backNumber')}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-left">
                      <button
                        type="button"
                        onClick={() => handleSortClick('amount')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] transition"
                      >
                        <span>مبلغ ({settings.currency})</span>
                        {renderSortIcon('amount')}
                      </button>
                    </th>
                    <th className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => handleSortClick('dueDate')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] transition"
                      >
                        <span>تاریخ سررسید</span>
                        {renderSortIcon('dueDate')}
                      </button>
                    </th>
                    <th className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => handleSortClick('bank')}
                        className="inline-flex items-center gap-1 hover:text-[#171717] transition"
                      >
                        <span>طرف‌حساب و بانک</span>
                        {renderSortIcon('bank')}
                      </button>
                    </th>
                    <th className="py-2.5 px-3">وضعیت چک</th>
                    <th className="py-2.5 px-2.5 text-center">تصویر</th>
                    <th className="py-2.5 px-3 text-center">عملیات سریع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {visibleCheques.map((chq) => {
                    const isRec = chq.type === 'receive';
                    const canDeposit = isRec && chq.status === 'pending';
                    const canEndorse = isRec && chq.status === 'pending';
                    const canPass =
                      (isRec && (chq.status === 'pending' || chq.status === 'deposited')) ||
                      (!isRec && chq.status === 'pending');
                    const canBounce = canPass || (isRec && chq.status === 'endorsed');
                    const canReturn = canPass;
                    const alertInfo = getChequeDueAlertInfo(chq, todayShamsi, currentStages);
                    const sayadFormatted = formatSayadId(chq.sayadId || chq.sayadNumber);
                    const isConfirmingDel = confirmDeleteId === chq.id;
                    const isSelected = selectedIdSet.has(chq.id);

                    return (
                      <tr
                        key={chq.id}
                        className={`transition ${
                          isSelected ? 'bg-[#ECF5F3]/55 hover:bg-[#ECF5F3]/80' : 'hover:bg-[#FBFBF9]'
                        }`}
                      >
                        {/* Row Checkbox */}
                        <td className="py-2.5 px-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleSelectCheque(chq.id)}
                            className="inline-flex items-center justify-center"
                            aria-label={`انتخاب چک ${chq.chequeNumber}`}
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-[#0F5C52]" />
                            ) : (
                              <Square className="w-4 h-4 text-[#A1A19A] hover:text-[#5C5C57]" />
                            )}
                          </button>
                        </td>

                        {/* PRIORITY 1: Cheque Number (Large, Crisp, Bold) + Secondary Metadata */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {isRec ? (
                              <FileCheck2 className="w-4 h-4 text-[#0F5C52] shrink-0" />
                            ) : (
                              <CreditCard className="w-4 h-4 text-[#B45309] shrink-0" />
                            )}
                            <span className="text-sm font-extrabold font-mono tabular-nums text-[#171717]">
                              {chq.chequeNumber}
                            </span>
                            <span
                              className={`text-[10.5px] font-semibold ${
                                isRec ? 'text-[#0F5C52]' : 'text-[#B45309]'
                              }`}
                            >
                              · {isRec ? 'دریافتی' : 'صادره'}
                            </span>
                          </div>
                          {sayadFormatted && (
                            <div className="text-[10.5px] text-[#8A8A82] font-mono tabular-nums mt-0.5">
                              <span dir="ltr">صیاد {sayadFormatted}</span>
                            </div>
                          )}
                        </td>

                        {/* Dedicated Back Number Column (پشت‌نمره) */}
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-center">
                          {chq.backNumber ? (
                            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-[#ECF5F3] border border-[#C6E2DC] font-mono text-xs font-extrabold text-[#0F5C52] tabular-nums">
                              {chq.backNumber}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onEditCheque(chq)}
                              className="text-[11px] text-[#8A8A82] hover:text-[#0F5C52] underline decoration-dotted"
                              title="ثبت پشت‌نمره برای این چک"
                            >
                              ثبت
                            </button>
                          )}
                        </td>

                        {/* PRIORITY 2: Amount (Large, Bold, Tabular) */}
                        <td className="py-2.5 px-3 whitespace-nowrap text-left">
                          <div className="text-sm font-extrabold font-mono tabular-nums text-[#171717]">
                            {formatCurrency(chq.amount, settings.currency)}
                          </div>
                        </td>

                        {/* PRIORITY 3: Due Date (Large, Bold, Tabular) + Countdown */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-extrabold font-mono tabular-nums text-[#0F5C52]">
                              {chq.dueDate}
                            </span>
                            {(chq.status === 'pending' || chq.status === 'deposited') &&
                              renderStageProgress(chq)}
                          </div>
                          {alertInfo ? (
                            <div
                              className={`text-[11px] font-semibold mt-0.5 flex items-center gap-1 ${
                                alertInfo.urgency === 'critical' || alertInfo.urgency === 'high'
                                  ? 'text-[#DC2626]'
                                  : alertInfo.urgency === 'medium'
                                  ? 'text-[#B45309]'
                                  : 'text-[#0F5C52]'
                              }`}
                            >
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>{alertInfo.countdownText}</span>
                            </div>
                          ) : (
                            <div className="text-[10.5px] text-[#8A8A82] mt-0.5 tabular-nums">
                              ثبت: {chq.issueDate}
                            </div>
                          )}
                        </td>

                        {/* Contact & Bank */}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-semibold text-[#171717]">{chq.contactName}</div>
                          <div className="text-[11px] text-[#5C5C57]">
                            {chq.bankName}
                            {chq.branchName ? ` · ${chq.branchName}` : ''}
                          </div>
                        </td>

                        {/* Status */}
                        <td className="py-2.5 px-3 whitespace-nowrap">{renderStatusText(chq)}</td>

                        {/* Cheque Image Thumbnail */}
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-center">
                          {chq.imageDataUrl ? (
                            <button
                              type="button"
                              onClick={() => setLightboxCheque(chq)}
                              className="inline-flex items-center justify-center rounded-lg overflow-hidden border border-[#DCDBD4] hover:border-[#0F5C52] transition"
                              title="مشاهده تصویر کامل چک"
                            >
                              <img
                                src={chq.imageDataUrl}
                                alt={`چک ${chq.chequeNumber}`}
                                className="w-11 h-6 object-cover"
                              />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onEditCheque(chq)}
                              className="p-1.5 text-[#8A8A82] hover:text-[#0F5C52] hover:bg-[#F4F4F0] rounded-lg transition"
                              title="پیوست تصویر چک"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>

                        {/* Quick Lifecycle Actions */}
                        <td className="py-2.5 px-3 whitespace-nowrap text-center">
                          <div className="flex items-center justify-center gap-1">
                            {canDeposit && (
                              <button
                                type="button"
                                onClick={() => onChequeAction(chq, 'deposit')}
                                className="px-2 py-1 text-[11px] font-semibold text-[#1D4ED8] bg-[#EBF4FF] hover:bg-[#DBEAFE] rounded-lg transition"
                                title="خواباندن چک به حساب بانکی"
                              >
                                خواباندن
                              </button>
                            )}
                            {canPass && (
                              <button
                                type="button"
                                onClick={() => onChequeAction(chq, 'pass')}
                                className="px-2 py-1 text-[11px] font-semibold text-[#0F5C52] bg-[#E9F4F2] hover:bg-[#D5EBE7] rounded-lg transition"
                                title={isRec ? 'وصول به بانک یا صندوق' : 'پاس شدن از بانک یا صندوق'}
                              >
                                {isRec ? 'وصول' : 'پاس'}
                              </button>
                            )}
                            {canEndorse && (
                              <button
                                type="button"
                                onClick={() => onChequeAction(chq, 'endorse')}
                                className="px-2 py-1 text-[11px] font-semibold text-[#7E22CE] bg-[#F3E8FF] hover:bg-[#E9D5FF] rounded-lg transition"
                                title="خرج چک به طرف‌حساب"
                              >
                                خرج
                              </button>
                            )}
                            {canBounce && (
                              <button
                                type="button"
                                onClick={() => onChequeAction(chq, 'bounce')}
                                className="p-1.5 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg transition"
                                title="برگشت به سرفصل اصلی طرف‌حساب"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canReturn && (
                              <button
                                type="button"
                                onClick={() => onChequeAction(chq, 'return')}
                                className="p-1.5 text-[#5C5C57] hover:bg-[#EFEFEA] rounded-lg transition"
                                title="استرداد لاشه چک"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {(chq.status === 'pending' || chq.status === 'deposited') && (
                              <button
                                type="button"
                                disabled={sendingChequeId === chq.id}
                                onClick={() => void handleSendSingleChequeReminder(chq.id)}
                                className="p-1.5 text-[#B45309] hover:bg-[#FEF3C7] rounded-lg transition disabled:opacity-40"
                                title="ارسال یادآور سررسید"
                              >
                                <Bell className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onEditCheque(chq)}
                              className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition"
                              title="ویرایش چک"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {isConfirmingDel ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteCheque(chq.id);
                                    setConfirmDeleteId(null);
                                    onFeedback('success', `چک شماره ${chq.chequeNumber} حذف شد.`);
                                  }}
                                  className="px-2 py-1 bg-[#DC2626] text-white rounded text-[10px] font-bold"
                                >
                                  حذف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 bg-[#EFEFEA] text-[#5C5C57] rounded text-[10px]"
                                >
                                  لغو
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(chq.id)}
                                className="p-1.5 text-[#8A8A82] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg transition"
                                title="حذف چک"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* 5. Selected Cheques Ras-Giri & Printable Report Modal */}
      {showRasReportModal && selectedCheques.length > 0 && (
        <ChequeRasReportModal
          selectedCheques={selectedCheques}
          initialBaseDate={rasBaseDate}
          onClose={() => setShowRasReportModal(false)}
        />
      )}

      {/* 6. Cheque Image Lightbox Viewer Modal */}
      {lightboxCheque && lightboxCheque.imageDataUrl && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-[2px] z-50 flex items-center justify-center p-3 sm:p-6"
          onClick={() => setLightboxCheque(null)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E5E5DF] max-w-3xl w-full max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#ECECE6] bg-[#FBFBF9] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-sm text-[#171717] truncate">
                  تصویر چک {lightboxCheque.type === 'receive' ? 'دریافتی' : 'صادره'} شماره{' '}
                  {lightboxCheque.chequeNumber} · {lightboxCheque.bankName}
                </div>
                <div className="text-xs text-[#5C5C57] tabular-nums mt-0.5">
                  {lightboxCheque.contactName} · مبلغ{' '}
                  {formatCurrency(lightboxCheque.amount, settings.currency)} · سررسید{' '}
                  {lightboxCheque.dueDate}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLightboxCheque(null)}
                className="p-1.5 rounded-lg text-[#5C5C57] hover:bg-[#EFEFEA] transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto bg-[#F4F4F0] p-4 flex items-center justify-center">
              <img
                src={lightboxCheque.imageDataUrl}
                alt={`تصویر چک ${lightboxCheque.chequeNumber}`}
                className="max-w-full max-h-[68dvh] object-contain rounded-xl border border-[#DCDBD4] bg-white"
              />
            </div>

            <div className="px-4 py-3 border-t border-[#ECECE6] bg-[#FBFBF9] flex items-center justify-between gap-2 pb-safe">
              <button
                type="button"
                onClick={() => {
                  const target = lightboxCheque;
                  setLightboxCheque(null);
                  onEditCheque(target);
                }}
                className="px-3.5 py-1.5 bg-white hover:bg-[#F2F2EE] border border-[#DCDBD4] text-xs font-semibold text-[#171717] rounded-lg flex items-center gap-1.5 transition"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>ویرایش یا تعویض تصویر</span>
              </button>

              <a
                href={lightboxCheque.imageDataUrl}
                download={`cheque-${lightboxCheque.chequeNumber}.jpg`}
                className="px-3.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B473F] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>دانلود تصویر چک</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
