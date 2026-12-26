import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AccountingProvider, useAccounting } from './context/AccountingContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Header } from './components/layout/Header';
import { Sidebar, NavTab, navTabToSectionKey, SIDEBAR_NAV_ORDER } from './components/layout/Sidebar';
import { StatusBar } from './components/layout/StatusBar';
import { DashboardView } from './components/dashboard/DashboardView';
import { InvoicesView } from './components/invoices/InvoicesView';
import { JournalVouchersView } from './components/vouchers/JournalVouchersView';
import { ChartOfAccountsView } from './components/accounts/ChartOfAccountsView';
import { ContactsView } from './components/contacts/ContactsView';
import { BankAndCashView } from './components/bank/BankAndCashView';
import { ProductsInventoryView } from './components/products/ProductsInventoryView';
import { WarehousesAndDispatchHub, WarehouseHubTab } from './components/warehouses/WarehousesAndDispatchHub';
import { ExpensesView } from './components/expenses/ExpensesView';
import { FinancialOperationsView } from './components/finance/FinancialOperationsView';
import { ChequeWorkbenchView } from './components/finance/ChequeWorkbenchView';
import { FinancialReportsView } from './components/reports/FinancialReportsView';
import { WeavingManagementView } from './components/weaving/WeavingManagementView';
import { SettingsView } from './components/settings/SettingsView';
import { UsersAndAuditView } from './components/users/UsersAndAuditView';
import { ChatView } from './components/chat/ChatView';
import { LoginGateScreen } from './components/auth/LoginGateScreen';
import { getApiUrl } from './utils/apiConfig';
import { getAuthHeaders, getInMemoryAuthToken } from './utils/authSessionStore';

import { InvoiceModal } from './components/invoices/InvoiceModal';
import { InvoicePrintModal } from './components/invoices/InvoicePrintModal';
import { VoucherModal } from './components/vouchers/VoucherModal';
import { ExpenseModal } from './components/expenses/ExpenseModal';
import { BackupManagerModal } from './components/backup/BackupManagerModal';
import { ReceiptPaymentModal } from './components/finance/ReceiptPaymentModal';
import { InitialFinancialYearModal } from './components/settings/InitialFinancialYearModal';
import { OfflineActivationGate } from './components/common/OfflineActivationGate';
import { OfflineIndicator } from './components/common/PWAStatusAndInstall';
import { NumpadCalculatorModal } from './components/common/NumpadCalculatorModal';
import { KeyboardCommandPalette } from './components/common/KeyboardCommandPalette';
import { KeyboardShortcutsModal } from './components/common/KeyboardShortcutsModal';
import { useGlobalKeyboardSystem } from './hooks/useGlobalKeyboardSystem';
import { Invoice } from './types/accounting';
import { toPersianDigits } from './utils/dateUtils';

import {
  LayoutDashboard,
  Receipt,
  FileSpreadsheet,
  FileCheck2,
  Coins,
  Menu,
  Plus,
  Warehouse,
  ArrowUpRight,
  ArrowDownLeft,
  CreditCard,
  Landmark,
  Users,
  Package,
  Network,
  BarChart3,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  RotateCcw,
  Check,
  X,
  MessageSquare,
  Layers,
  ClipboardList,
} from 'lucide-react';

const VALID_TABS: NavTab[] = [
  'dashboard',
  'finance',
  'cheques',
  'invoices',
  'vouchers',
  'accounts',
  'contacts',
  'banks',
  'products',
  'warehouses',
  'expenses',
  'reports',
  'weaving',
  'chat',
  'users_audit',
  'settings',
];

const MOBILE_BOTTOM_NAV_STORAGE_KEY = 'meh_mobile_bottom_nav_v1';
const DEFAULT_MOBILE_SLOTS: [NavTab, NavTab, NavTab] = ['dashboard', 'cheques', 'warehouses'];

const MOBILE_NAV_META: Record<
  NavTab,
  { label: string; shortDesc: string; icon: React.ComponentType<{ className?: string }> }
> = {
  dashboard: { label: 'داشبورد', shortDesc: 'خلاصه وضعیت مالی', icon: LayoutDashboard },
  cheques: { label: 'دفتر چک', shortDesc: 'عملیات سریع و رأس‌گیری', icon: FileCheck2 },
  finance: { label: 'مالی و تایید', shortDesc: 'دریافت، پرداخت و تایید', icon: Coins },
  invoices: { label: 'فاکتورها', shortDesc: 'خرید و فروش', icon: Receipt },
  warehouses: { label: 'انبارداری', shortDesc: 'انبارها، حواله و گزارش', icon: Warehouse },
  vouchers: { label: 'اسناد', shortDesc: 'دفتر روزنامه و اسناد', icon: FileSpreadsheet },
  expenses: { label: 'هزینه‌ها', shortDesc: 'ثبت هزینه‌های جاری', icon: CreditCard },
  banks: { label: 'بانک و صندوق', shortDesc: 'حساب‌های بانکی و نقد', icon: Landmark },
  contacts: { label: 'اشخاص', shortDesc: 'مشتریان و تامین‌کنندگان', icon: Users },
  products: { label: 'کالاها', shortDesc: 'موجودی و لیست کالا', icon: Package },
  accounts: { label: 'کدینگ', shortDesc: 'سرفصل‌های حسابداری', icon: Network },
  reports: { label: 'گزارش‌ها', shortDesc: 'تراز، سود و زیان، بدهکاران', icon: BarChart3 },
  weaving: { label: 'نخ و بافندگی', shortDesc: 'مانده نخ بافندگان و ضایعات', icon: Layers },
  chat: { label: 'گفتگو', shortDesc: 'پی وی، گروه و ارسال گزارش', icon: MessageSquare },
  users_audit: { label: 'کاربران', shortDesc: 'دسترسی‌ها و گزارش عملکرد', icon: ShieldCheck },
  settings: { label: 'تنظیمات', shortDesc: 'شرکت و سال مالی', icon: Settings },
};

function loadSavedMobileSlots(): [NavTab, NavTab, NavTab] {
  try {
    const raw = localStorage.getItem(MOBILE_BOTTOM_NAV_STORAGE_KEY);
    if (!raw) return DEFAULT_MOBILE_SLOTS;
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      parsed.every((t) => typeof t === 'string' && VALID_TABS.includes(t as NavTab))
    ) {
      return [parsed[0] as NavTab, parsed[1] as NavTab, parsed[2] as NavTab];
    }
  } catch {}
  return DEFAULT_MOBILE_SLOTS;
}

const AccountingApp: React.FC = () => {
  const {
    invoices,
    vouchers,
    contacts,
    products,
    cheques,
    dispatchOrders,
    paymentApprovals,
    settings,
    updateSettings,
    financialYears,
  } = useAccounting();
  const { isLoading: isAuthLoading, requiresLogin, canAccessSection, hasPermission } = useAuth();

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    try {
      const tabParam = new URLSearchParams(window.location.search).get('tab') as NavTab | null;
      if (tabParam && VALID_TABS.includes(tabParam)) return tabParam;
    } catch {}
    return 'dashboard';
  });
  const [, setSearchQuery] = useState('');
  const [warehouseInitialTab, setWarehouseInitialTab] = useState<WarehouseHubTab>('receipts');
  const [warehouseTabNonce, setWarehouseTabNonce] = useState(0);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isMobileQuickSheetOpen, setIsMobileQuickSheetOpen] = useState(false);
  const [mobileNavSlots, setMobileNavSlots] = useState<[NavTab, NavTab, NavTab]>(loadSavedMobileSlots);
  const [isCustomizeNavOpen, setIsCustomizeNavOpen] = useState(false);
  const [editingSlotIndex, setEditingSlotIndex] = useState<0 | 1 | 2>(0);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);

  const pendingDispatchCount = dispatchOrders.filter(
    (d) => d.status === 'pending_warehouse' || d.status === 'scanning'
  ).length;

  const pendingPaymentApprovalsCount = paymentApprovals.filter(
    (p) => p.status === 'pending_manager'
  ).length;

  // Quick action modals
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [quickPrintInvoice, setQuickPrintInvoice] = useState<Invoice | null>(null);
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [quickFinanceModalType, setQuickFinanceModalType] = useState<'receipt' | 'payment' | null>(
    null
  );
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const [calculatorFocusSignal, setCalculatorFocusSignal] = useState(0);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  // Navigation history for Back / Forward menu switching (Desktop + Android Back + iOS Swipe Back)
  const [tabHistoryState, setTabHistoryState] = useState<{ stack: NavTab[]; index: number }>(() => ({
    stack: [activeTab],
    index: 0,
  }));
  const [showExitHintToast, setShowExitHintToast] = useState(false);
  const exitHintTimerRef = useRef<number | null>(null);
  const lastExitPressRef = useRef<number>(0);

  const navigateToTab = useCallback((nextTab: NavTab) => {
    setActiveTab(nextTab);
    setTabHistoryState((prev) => {
      if (prev.stack[prev.index] === nextTab) return prev;
      const sliced = prev.stack.slice(0, prev.index + 1);
      const nextStack = [...sliced, nextTab].slice(-40);
      return { stack: nextStack, index: nextStack.length - 1 };
    });
  }, []);

  const allowedOrderedTabs = SIDEBAR_NAV_ORDER.filter(
    (t) => t === 'chat' || canAccessSection(navTabToSectionKey(t))
  );

  const stepSidebarMenu = (delta: -1 | 1) => {
    if (allowedOrderedTabs.length === 0) return;
    const idx = allowedOrderedTabs.indexOf(activeTab);
    const nextIdx =
      idx === -1
        ? 0
        : (idx + delta + allowedOrderedTabs.length) % allowedOrderedTabs.length;
    navigateToTab(allowedOrderedTabs[nextIdx]);
  };

  const goBackMenu = () => {
    if (tabHistoryState.index > 0) {
      const nextIndex = tabHistoryState.index - 1;
      const targetTab = tabHistoryState.stack[nextIndex];
      setTabHistoryState((prev) => ({ ...prev, index: nextIndex }));
      setActiveTab(targetTab);
    } else {
      stepSidebarMenu(-1);
    }
  };

  const goForwardMenu = () => {
    if (tabHistoryState.index < tabHistoryState.stack.length - 1) {
      const nextIndex = tabHistoryState.index + 1;
      const targetTab = tabHistoryState.stack[nextIndex];
      setTabHistoryState((prev) => ({ ...prev, index: nextIndex }));
      setActiveTab(targetTab);
    } else {
      stepSidebarMenu(1);
    }
  };

  // Live snapshot ref so popstate & iOS edge-swipe handlers always see current UI state without re-binding listeners
  const backStateRef = useRef({
    activeTab,
    tabHistoryState,
    isCommandPaletteOpen,
    isShortcutsModalOpen,
    isCustomizeNavOpen,
    isMobileQuickSheetOpen,
    isMobileDrawerOpen,
    quickPrintInvoice,
    isInvoiceModalOpen,
    isVoucherModalOpen,
    isExpenseModalOpen,
    isBackupModalOpen,
    quickFinanceModalType,
    isCalculatorOpen,
    canAccessDashboard: canAccessSection(navTabToSectionKey('dashboard')),
  });
  backStateRef.current = {
    activeTab,
    tabHistoryState,
    isCommandPaletteOpen,
    isShortcutsModalOpen,
    isCustomizeNavOpen,
    isMobileQuickSheetOpen,
    isMobileDrawerOpen,
    quickPrintInvoice,
    isInvoiceModalOpen,
    isVoucherModalOpen,
    isExpenseModalOpen,
    isBackupModalOpen,
    quickFinanceModalType,
    isCalculatorOpen,
    canAccessDashboard: canAccessSection(navTabToSectionKey('dashboard')),
  };

  const triggerExitHint = useCallback(() => {
    setShowExitHintToast(true);
    if (exitHintTimerRef.current) {
      window.clearTimeout(exitHintTimerRef.current);
    }
    exitHintTimerRef.current = window.setTimeout(() => {
      setShowExitHintToast(false);
    }, 2200);
  }, []);

  const handleMobileBackStep = useCallback(
    (source: 'popstate' | 'swipe'): boolean => {
      const s = backStateRef.current;

      // 1. Close topmost open drawer, sheet, or app-level modal first
      if (s.isCommandPaletteOpen) {
        setIsCommandPaletteOpen(false);
        return true;
      }
      if (s.isShortcutsModalOpen) {
        setIsShortcutsModalOpen(false);
        return true;
      }
      if (s.isCustomizeNavOpen) {
        setIsCustomizeNavOpen(false);
        return true;
      }
      if (s.isMobileQuickSheetOpen) {
        setIsMobileQuickSheetOpen(false);
        return true;
      }
      if (s.isMobileDrawerOpen) {
        setIsMobileDrawerOpen(false);
        return true;
      }
      if (s.quickPrintInvoice) {
        setQuickPrintInvoice(null);
        return true;
      }
      if (s.isInvoiceModalOpen) {
        setIsInvoiceModalOpen(false);
        return true;
      }
      if (s.isVoucherModalOpen) {
        setIsVoucherModalOpen(false);
        return true;
      }
      if (s.isExpenseModalOpen) {
        setIsExpenseModalOpen(false);
        return true;
      }
      if (s.isBackupModalOpen) {
        setIsBackupModalOpen(false);
        return true;
      }
      if (s.quickFinanceModalType) {
        setQuickFinanceModalType(null);
        return true;
      }
      if (s.isCalculatorOpen) {
        setIsCalculatorOpen(false);
        return true;
      }

      // 2. If a nested modal is open inside the active view, forward Escape to close it cleanly
      const nestedModal = document.querySelector('.fixed.inset-0');
      if (nestedModal) {
        const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        if (document.activeElement && nestedModal.contains(document.activeElement)) {
          document.activeElement.dispatchEvent(escEvent);
        }
        window.dispatchEvent(escEvent);
        return true;
      }

      // 3. Walk back through visited menu history stack
      if (s.tabHistoryState.index > 0) {
        const nextIndex = s.tabHistoryState.index - 1;
        const targetTab = s.tabHistoryState.stack[nextIndex];
        setTabHistoryState((prev) => ({ ...prev, index: nextIndex }));
        setActiveTab(targetTab);
        return true;
      }

      // 4. If on any sub-menu with no history left, return to Dashboard instead of closing the app
      if (s.activeTab !== 'dashboard' && s.canAccessDashboard) {
        setTabHistoryState({ stack: ['dashboard'], index: 0 });
        setActiveTab('dashboard');
        return true;
      }

      // 5. Already on Dashboard with no overlays: on Android Back use double-back-to-exit; on iOS swipe stay inside app
      if (source === 'popstate') {
        const now = Date.now();
        if (now - lastExitPressRef.current < 2200) {
          return false; // Allow closing on intentional second quick press
        }
        lastExitPressRef.current = now;
        triggerExitHint();
        return true;
      }
      return true;
    },
    [triggerExitHint]
  );

  // Android Hardware/Gesture Back Button & iOS History Popstate Trap
  useEffect(() => {
    if (typeof window === 'undefined' || isAuthLoading || requiresLogin) return;

    const pushGuard = () => {
      try {
        window.history.pushState({ mehBackGuard: 'app', ts: Date.now() }, '');
      } catch {
        // Ignore restricted history environments
      }
    };

    // Ensure at least two entries exist (root + active app guard) so first Back fires popstate instead of closing PWA
    const currentState = window.history.state as { mehBackGuard?: string } | null;
    if (!currentState?.mehBackGuard) {
      try {
        window.history.replaceState({ mehBackGuard: 'root' }, '');
        pushGuard();
      } catch {
        // Ignore restricted history environments
      }
    }

    const onPopState = () => {
      const handled = handleMobileBackStep('popstate');
      if (handled) {
        pushGuard();
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (exitHintTimerRef.current) {
        window.clearTimeout(exitHintTimerRef.current);
      }
    };
  }, [handleMobileBackStep, isAuthLoading, requiresLogin]);

  // iOS Safari / PWA Edge Swipe-Back Gesture (supports both left-edge→right and RTL right-edge→left swipes)
  useEffect(() => {
    if (typeof window === 'undefined' || isAuthLoading || requiresLogin) return;

    let startX = 0;
    let startY = 0;
    let startedAtEdge = false;
    let startEdgeSide: 'left' | 'right' | null = null;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        startedAtEdge = false;
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && target.closest('input, textarea, select, [data-no-swipe-back="true"]')) {
        startedAtEdge = false;
        return;
      }
      const touch = e.touches[0];
      const w = window.innerWidth || 0;
      const edgeThreshold = 28;
      if (touch.clientX <= edgeThreshold) {
        startedAtEdge = true;
        startEdgeSide = 'left';
        startX = touch.clientX;
        startY = touch.clientY;
      } else if (touch.clientX >= w - edgeThreshold) {
        startedAtEdge = true;
        startEdgeSide = 'right';
        startX = touch.clientX;
        startY = touch.clientY;
      } else {
        startedAtEdge = false;
        startEdgeSide = null;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!startedAtEdge || !startEdgeSide || e.changedTouches.length !== 1) {
        startedAtEdge = false;
        return;
      }
      const touch = e.changedTouches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      startedAtEdge = false;

      const isDecisiveHorizontal = Math.abs(dx) > 72 && Math.abs(dx) > Math.abs(dy) * 1.6;
      const swipedInward =
        (startEdgeSide === 'left' && dx > 72) || (startEdgeSide === 'right' && dx < -72);

      if (isDecisiveHorizontal && swipedInward) {
        handleMobileBackStep('swipe');
      }
      startEdgeSide = null;
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [handleMobileBackStep, isAuthLoading, requiresLogin]);

  const { lastFocusedInputRef } = useGlobalKeyboardSystem({
    enabled: !isAuthLoading && !requiresLogin,
    canAccessSection,
    canCreate: hasPermission('canCreate'),
    onNavigate: navigateToTab,
    onGoBackMenu: goBackMenu,
    onGoForwardMenu: goForwardMenu,
    onStepMenu: stepSidebarMenu,
    onOpenInvoice: () => setIsInvoiceModalOpen(true),
    onOpenVoucher: () => setIsVoucherModalOpen(true),
    onOpenReceipt: () => setQuickFinanceModalType('receipt'),
    onOpenPayment: () => setQuickFinanceModalType('payment'),
    onOpenExpense: () => setIsExpenseModalOpen(true),
    isShortcutsOpen: isShortcutsModalOpen,
    setIsShortcutsOpen: setIsShortcutsModalOpen,
    isCalculatorOpen,
    setIsCalculatorOpen,
    onFocusCalculator: () => setCalculatorFocusSignal((c) => c + 1),
    isCommandPaletteOpen,
    setIsCommandPaletteOpen,
  });

  // Navigate to exact tab when user clicks an OS notification
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data && data.type === 'NAVIGATE_TAB' && VALID_TABS.includes(data.tab)) {
        navigateToTab(data.tab as NavTab);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage);
  }, [navigateToTab]);

  // Ensure activeTab is always within user's authorized sections
  useEffect(() => {
    if (isAuthLoading || requiresLogin) return;
    if (activeTab === 'chat') return;
    if (!canAccessSection(navTabToSectionKey(activeTab))) {
      const firstAllowed = VALID_TABS.find((t) => t === 'chat' || canAccessSection(navTabToSectionKey(t)));
      if (firstAllowed) setActiveTab(firstAllowed);
    }
  }, [activeTab, canAccessSection, isAuthLoading, requiresLogin]);

  // Keep chat unread badge live + handle cross-screen "ارسال به گفتگو" events
  useEffect(() => {
    const refreshUnread = async () => {
      if (!getInMemoryAuthToken()) return;
      try {
        const res = await fetch(getApiUrl('/api/chat/unread-count'), {
          headers: getAuthHeaders(),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.ok && typeof data.unreadCount === 'number') {
          setChatUnreadCount(data.unreadCount);
        }
      } catch {
        // silent
      }
    };

    const handleChatEvent = () => {
      void refreshUnread();
    };
    const handleOpenChatReport = () => {
      navigateToTab('chat');
    };

    if (!isAuthLoading && !requiresLogin) {
      void refreshUnread();
    }
    window.addEventListener('meh:chat-event', handleChatEvent);
    window.addEventListener('meh:open-chat-report', handleOpenChatReport);
    return () => {
      window.removeEventListener('meh:chat-event', handleChatEvent);
      window.removeEventListener('meh:open-chat-report', handleOpenChatReport);
    };
  }, [isAuthLoading, requiresLogin]);

  const updateMobileSlots = (next: [NavTab, NavTab, NavTab]) => {
    setMobileNavSlots(next);
    try {
      localStorage.setItem(MOBILE_BOTTOM_NAV_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const assignTabToSlot = (slotIdx: 0 | 1 | 2, tab: NavTab) => {
    const next: [NavTab, NavTab, NavTab] = [...mobileNavSlots] as [NavTab, NavTab, NavTab];
    const existingIdx = next.indexOf(tab);
    if (existingIdx !== -1 && existingIdx !== slotIdx) {
      // Swap smoothly so user never loses a slot to duplicates
      next[existingIdx] = next[slotIdx];
    }
    next[slotIdx] = tab;
    updateMobileSlots(next);
  };

  const allowedMobileTabs = VALID_TABS.filter((tab) => canAccessSection(navTabToSectionKey(tab)));

  // Resolve visible mobile slots ensuring every slot is authorized for the signed-in user
  const resolvedMobileSlots: NavTab[] = (() => {
    const picked: NavTab[] = [];
    for (const slot of mobileNavSlots) {
      if (canAccessSection(navTabToSectionKey(slot)) && !picked.includes(slot)) {
        picked.push(slot);
      }
    }
    for (const fallback of allowedMobileTabs) {
      if (picked.length >= 3) break;
      if (!picked.includes(fallback)) picked.push(fallback);
    }
    return picked;
  })();

  const renderMobileNavSlotButton = (tab: NavTab) => {
    const meta = MOBILE_NAV_META[tab];
    const Icon = meta.icon;
    const isActive = activeTab === tab;
    const badgeCount =
      tab === 'finance'
        ? pendingPaymentApprovalsCount
        : tab === 'warehouses'
        ? pendingDispatchCount
        : tab === 'chat'
        ? chatUnreadCount
        : 0;
    const badgeColor = tab === 'finance' ? 'bg-[#B91C1C]' : 'bg-[#0F5C52]';

    return (
      <button
        key={tab}
        type="button"
        onClick={() => navigateToTab(tab)}
        className={`flex-1 flex flex-col items-center justify-center py-1 text-[9.5px] font-medium relative transition min-w-0 ${
          isActive ? 'text-[#0F5C52] font-semibold' : 'text-[#8A8A82]'
        }`}
      >
        <Icon className="w-4 h-4 mb-0.5 shrink-0" />
        <span className="truncate max-w-full px-0.5">{meta.label}</span>
        {badgeCount > 0 && (
          <span
            className={`absolute top-0 right-3 min-w-[14px] h-3.5 px-1 rounded-full ${badgeColor} text-white text-[8.5px] tabular-nums font-bold flex items-center justify-center`}
          >
            {toPersianDigits(badgeCount)}
          </span>
        )}
      </button>
    );
  };

  if (isAuthLoading || requiresLogin) {
    return <LoginGateScreen companyName={settings.companyName} />;
  }

  return (
    <div
      dir="rtl"
      className="flex flex-col h-[100dvh] w-full min-h-[100dvh] bg-[#F7F7F5] text-[#171717] overflow-x-hidden overflow-y-hidden antialiased"
    >
      <OfflineIndicator />

      <Header
        activeTab={activeTab}
        onNavigate={navigateToTab}
        onGoBackMenu={goBackMenu}
        onGoForwardMenu={goForwardMenu}
        onOpenQuickInvoice={() => setIsInvoiceModalOpen(true)}
        onOpenQuickVoucher={() => setIsVoucherModalOpen(true)}
        onOpenQuickContact={() => navigateToTab('contacts')}
        onOpenQuickExpense={() => setIsExpenseModalOpen(true)}
        onOpenQuickPayment={() => setQuickFinanceModalType('payment')}
        onOpenQuickReceipt={() => setQuickFinanceModalType('receipt')}
        onOpenBackupManager={() => setIsBackupModalOpen(true)}
        onOpenCalculator={() => {
          if (isCalculatorOpen) {
            setCalculatorFocusSignal((c) => c + 1);
          } else {
            setIsCalculatorOpen(true);
          }
        }}
        onOpenShortcuts={() => setIsShortcutsModalOpen((prev) => !prev)}
        onOpenCommandPalette={() => setIsCommandPaletteOpen((prev) => !prev)}
        onToggleMobileMenu={() => setIsMobileDrawerOpen(true)}
        onSearchChange={setSearchQuery}
        chatUnreadCount={chatUnreadCount}
      />

      <div className="flex flex-1 overflow-hidden relative">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={navigateToTab}
          invoicesCount={invoices.length}
          vouchersCount={vouchers.length}
          contactsCount={contacts.length}
          productsCount={products.length}
          chequesCount={cheques.length}
          pendingPaymentApprovalsCount={pendingPaymentApprovalsCount}
          dispatchCount={pendingDispatchCount > 0 ? pendingDispatchCount : undefined}
          chatUnreadCount={chatUnreadCount}
          isOpenMobile={isMobileDrawerOpen}
          onCloseMobile={() => setIsMobileDrawerOpen(false)}
          onOpenBackupManager={() => setIsBackupModalOpen(true)}
          onOpenCustomizeBottomNav={() => setIsCustomizeNavOpen(true)}
          currency={settings.currency}
          onToggleCurrency={() =>
            updateSettings({ currency: settings.currency === 'تومان' ? 'ریال' : 'تومان' })
          }
        />

        <main className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-2 sm:px-2.5 sm:py-2 lg:px-3 lg:py-2 bg-[#F7F7F5] pb-14 lg:pb-2.5">
          <div className="w-full">
            {activeTab === 'dashboard' && (
              <DashboardView
                onNavigate={setActiveTab}
                onOpenInvoiceModal={() => setIsInvoiceModalOpen(true)}
                onOpenVoucherModal={() => setIsVoucherModalOpen(true)}
                onOpenExpenseModal={() => setIsExpenseModalOpen(true)}
                onOpenPaymentModal={() => setQuickFinanceModalType('payment')}
              />
            )}

            {activeTab === 'finance' && <FinancialOperationsView />}
            {activeTab === 'cheques' && <ChequeWorkbenchView />}
            {activeTab === 'invoices' && <InvoicesView />}
            {activeTab === 'vouchers' && <JournalVouchersView />}
            {activeTab === 'accounts' && <ChartOfAccountsView />}
            {activeTab === 'contacts' && <ContactsView />}
            {activeTab === 'banks' && <BankAndCashView />}
            {activeTab === 'products' && <ProductsInventoryView />}
            {activeTab === 'warehouses' && (
              <WarehousesAndDispatchHub
                initialTab={warehouseInitialTab}
                initialTabNonce={warehouseTabNonce}
              />
            )}
            {activeTab === 'expenses' && <ExpensesView />}
            {activeTab === 'reports' && <FinancialReportsView />}
            {activeTab === 'weaving' && <WeavingManagementView />}
            {activeTab === 'chat' && <ChatView onUnreadCountChange={setChatUnreadCount} />}
            {activeTab === 'users_audit' && <UsersAndAuditView />}
            {activeTab === 'settings' && <SettingsView />}
          </div>
        </main>
      </div>

      {/* Mobile Quick-Action Bottom Sheet (Calm, Self-Explanatory) */}
      {isMobileQuickSheetOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-neutral-950/45 backdrop-blur-[2px]">
          <div onClick={() => setIsMobileQuickSheetOpen(false)} className="absolute inset-0" />
          <div className="relative w-full max-w-md bg-white rounded-t-3xl shadow-2xl border-t border-[#E5E5DF] px-4 pt-3 pb-4 pb-safe space-y-3 z-10">
            <div className="w-10 h-1 bg-[#D4D4CC] rounded-full mx-auto" />
            <div className="flex items-center justify-between pt-1">
              <div>
                <h3 className="font-bold text-sm text-[#171717]">چه عملیاتی ثبت می‌کنید؟</h3>
                <p className="text-[11px] text-[#8A8A82]">گزینه مورد نظر را انتخاب کنید</p>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileQuickSheetOpen(false)}
                className="p-2 text-[#5C5C57] hover:text-[#171717] rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="divide-y divide-[#EFEFEA] border border-[#E5E5DF] rounded-2xl overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => {
                  setIsMobileQuickSheetOpen(false);
                  setWarehouseInitialTab('dispatch');
                  setWarehouseTabNonce((n) => n + 1);
                  navigateToTab('warehouses');
                }}
                className="w-full px-4 py-3 bg-[#ECF5F3]/65 hover:bg-[#ECF5F3] flex items-center gap-3 text-right transition"
              >
                <div className="w-9 h-9 rounded-xl bg-[#0F5C52] text-white flex items-center justify-center shrink-0">
                  <ClipboardList className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[#0F5C52]">ثبت حواله خروج (بیجک فروش)</div>
                  <div className="text-[11px] text-[#5C5C57]">اولویت فروش — صدور بیجک و ارسال به انبار</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileQuickSheetOpen(false);
                  setIsInvoiceModalOpen(true);
                }}
                className="w-full px-4 py-3 bg-white hover:bg-[#F7F7F5] flex items-center gap-3 text-right transition"
              >
                <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
                  <Receipt className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-[#171717]">صدور فاکتور فروش یا خرید</div>
                  <div className="text-[11px] text-[#8A8A82]">ثبت اقلام کالا و تسویه آنی</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileQuickSheetOpen(false);
                  setActiveTab('cheques');
                }}
                className="w-full px-4 py-3 bg-white hover:bg-[#F7F7F5] flex items-center gap-3 text-right transition"
              >
                <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
                  <FileCheck2 className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-[#171717]">عملیات و دفتر چک</div>
                  <div className="text-[11px] text-[#8A8A82]">ثبت چک، عملیات گروهی سریع و رأس‌گیری</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileQuickSheetOpen(false);
                  setQuickFinanceModalType('payment');
                }}
                className="w-full px-4 py-3 bg-white hover:bg-[#F7F7F5] flex items-center gap-3 text-right transition"
              >
                <div className="w-9 h-9 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
                  <ArrowUpRight className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-[#171717]">ثبت درخواست پرداخت وجه</div>
                  <div className="text-[11px] text-[#8A8A82]">ارسال برای تایید نهایی مدیر در کارتابل</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileQuickSheetOpen(false);
                  setQuickFinanceModalType('receipt');
                }}
                className="w-full px-4 py-3 bg-white hover:bg-[#F7F7F5] flex items-center gap-3 text-right transition"
              >
                <div className="w-9 h-9 rounded-xl bg-[#F0FDF4] text-[#15803D] flex items-center justify-center shrink-0">
                  <ArrowDownLeft className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-[#171717]">دریافت وجه از مشتری</div>
                  <div className="text-[11px] text-[#8A8A82]">واریز به بانک، کارتخوان یا صندوق</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileQuickSheetOpen(false);
                  setActiveTab('warehouses');
                }}
                className="w-full px-4 py-3 bg-white hover:bg-[#F7F7F5] flex items-center gap-3 text-right transition"
              >
                <div className="w-9 h-9 rounded-xl bg-[#F2F2EE] text-[#262624] flex items-center justify-center shrink-0">
                  <Warehouse className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-[#171717]">انبارداری، حواله و گزارش کالا</div>
                  <div className="text-[11px] text-[#8A8A82]">موجودی انبارها، بیجک خروج و کاردکس کالا</div>
                </div>
              </button>

              <div className="grid grid-cols-2 divide-x divide-x-reverse divide-[#EFEFEA] bg-[#FBFBF9]">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileQuickSheetOpen(false);
                    setIsVoucherModalOpen(true);
                  }}
                  className="py-3 px-3 flex items-center justify-center gap-2 text-[#262624] font-medium hover:bg-[#F2F2EE] transition"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#5C5C57]" />
                  <span>سند دستی</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileQuickSheetOpen(false);
                    setIsExpenseModalOpen(true);
                  }}
                  className="py-3 px-3 flex items-center justify-center gap-2 text-[#262624] font-medium hover:bg-[#F2F2EE] transition"
                >
                  <CreditCard className="w-4 h-4 text-[#5C5C57]" />
                  <span>ثبت هزینه</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setIsMobileQuickSheetOpen(false);
                setIsCustomizeNavOpen(true);
              }}
              className="w-full py-2 px-3 rounded-xl border border-[#E5E5DF] bg-[#FBFBF9] text-[11px] font-medium text-[#5C5C57] hover:text-[#171717] flex items-center justify-center gap-1.5 transition"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#0F5C52]" />
              <span>تنظیم و شخصی‌سازی میانبرهای نوار پایین</span>
            </button>
          </div>
        </div>
      )}

      {/* Mobile Bottom-Bar Customization Sheet */}
      {isCustomizeNavOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-neutral-950/45 backdrop-blur-[2px]">
          <div onClick={() => setIsCustomizeNavOpen(false)} className="absolute inset-0" />
          <div className="relative w-full max-w-md bg-white rounded-t-3xl shadow-2xl border-t border-[#E5E5DF] px-4 pt-3 pb-4 pb-safe space-y-3 z-10 max-h-[88dvh] flex flex-col">
            <div className="w-10 h-1 bg-[#D4D4CC] rounded-full mx-auto shrink-0" />
            <div className="flex items-center justify-between pt-0.5 shrink-0">
              <div>
                <h3 className="font-bold text-sm text-[#171717]">شخصی‌سازی نوار پایین موبایل</h3>
                <p className="text-[11px] text-[#8A8A82]">
                  جایگاه دلخواه را لمس کرده و بخش مورد استفاده خود را انتخاب کنید
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCustomizeNavOpen(false)}
                className="p-2 text-[#5C5C57] hover:text-[#171717] rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Live Interactive Preview of the 3 Customizable Slots */}
            <div className="bg-[#F7F7F5] border border-[#E5E5DF] rounded-2xl p-2 shrink-0">
              <div className="text-[10px] text-[#8A8A82] px-1 mb-1.5">
                پیش‌نمایش نوار پایین (روی هر جایگاه بزنید تا تغییر دهید)
              </div>
              <div className="grid grid-cols-5 items-center gap-1 bg-white border border-[#E5E5DF] rounded-xl p-1">
                {([0, 1] as const).map((idx) => {
                  const slotTab = resolvedMobileSlots[idx] || mobileNavSlots[idx];
                  const meta = MOBILE_NAV_META[slotTab];
                  const Icon = meta.icon;
                  const isEditing = editingSlotIndex === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setEditingSlotIndex(idx)}
                      className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-lg text-[9.5px] transition border ${
                        isEditing
                          ? 'bg-[#ECF5F3] border-[#0F5C52] text-[#0F5C52] font-bold'
                          : 'bg-transparent border-transparent text-[#5C5C57] hover:bg-[#F7F7F5]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 mb-0.5" />
                      <span className="truncate max-w-full">{meta.label}</span>
                    </button>
                  );
                })}

                <div className="flex items-center justify-center">
                  <div className="w-8 h-8 rounded-lg bg-[#0F5C52]/15 text-[#0F5C52] flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </div>
                </div>

                {(() => {
                  const slotTab = resolvedMobileSlots[2] || mobileNavSlots[2];
                  const meta = MOBILE_NAV_META[slotTab];
                  const Icon = meta.icon;
                  const isEditing = editingSlotIndex === 2;
                  return (
                    <button
                      type="button"
                      onClick={() => setEditingSlotIndex(2)}
                      className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-lg text-[9.5px] transition border ${
                        isEditing
                          ? 'bg-[#ECF5F3] border-[#0F5C52] text-[#0F5C52] font-bold'
                          : 'bg-transparent border-transparent text-[#5C5C57] hover:bg-[#F7F7F5]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 mb-0.5" />
                      <span className="truncate max-w-full">{meta.label}</span>
                    </button>
                  );
                })()}

                <div className="flex flex-col items-center justify-center py-1.5 px-1 text-[9.5px] text-[#A1A19A]">
                  <Menu className="w-3.5 h-3.5 mb-0.5" />
                  <span>بیشتر</span>
                </div>
              </div>
            </div>

            {/* Selectable Sections Grid */}
            <div className="overflow-y-auto flex-1 pr-0.5">
              <div className="text-[11px] font-semibold text-[#262624] mb-1.5">
                انتخاب بخش برای جایگاه{' '}
                {editingSlotIndex === 0 ? 'اول (راست)' : editingSlotIndex === 1 ? 'دوم (کنار +)' : 'سوم (سمت چپ +)'}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {allowedMobileTabs.map((tab) => {
                  const meta = MOBILE_NAV_META[tab];
                  const Icon = meta.icon;
                  const isCurrentInSlot = mobileNavSlots[editingSlotIndex] === tab;
                  const otherSlotIdx = mobileNavSlots.indexOf(tab);
                  const isAssignedElsewhere = otherSlotIdx !== -1 && otherSlotIdx !== editingSlotIndex;

                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => assignTabToSlot(editingSlotIndex, tab)}
                      className={`p-2.5 rounded-xl border text-right flex items-center gap-2 transition ${
                        isCurrentInSlot
                          ? 'bg-[#ECF5F3] border-[#0F5C52] text-[#0F5C52]'
                          : 'bg-white border-[#E5E5DF] text-[#262624] hover:bg-[#F7F7F5]'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isCurrentInSlot ? 'text-[#0F5C52]' : 'text-[#8A8A82]'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{meta.label}</div>
                        <div className="text-[10px] text-[#8A8A82] truncate">
                          {isAssignedElsewhere
                            ? `در جایگاه ${toPersianDigits(otherSlotIdx + 1)}`
                            : meta.shortDesc}
                        </div>
                      </div>
                      {isCurrentInSlot && <Check className="w-3.5 h-3.5 text-[#0F5C52] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer Controls */}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E5E5DF] shrink-0">
              <button
                type="button"
                onClick={() => updateMobileSlots(DEFAULT_MOBILE_SLOTS)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E5DF] text-xs font-medium text-[#5C5C57] hover:bg-[#F7F7F5] transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>پیش‌فرض</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCustomizeNavOpen(false)}
                className="flex-1 py-2 px-4 rounded-xl bg-[#0F5C52] hover:bg-[#0B463E] text-white text-xs font-semibold transition"
              >
                ذخیره و بستن
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ultra-Compact User-Customizable Mobile Bottom Navigation Bar */}
      <nav className="lg:hidden no-print fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-[#E5E5DF] z-30 flex items-center justify-around px-1 pt-0.5 pb-safe">
        {resolvedMobileSlots[0] && renderMobileNavSlotButton(resolvedMobileSlots[0])}
        {resolvedMobileSlots[1] && renderMobileNavSlotButton(resolvedMobileSlots[1])}

        {hasPermission('canCreate') && (
          <div className="px-1.5 flex items-center justify-center shrink-0">
            <button
              type="button"
              onClick={() => setIsMobileQuickSheetOpen(true)}
              aria-label="ثبت جدید"
              className="flex items-center justify-center -mt-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl w-9 h-9 shadow-sm active:scale-95 transition"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        )}

        {resolvedMobileSlots[2] && renderMobileNavSlotButton(resolvedMobileSlots[2])}

        <button
          type="button"
          onClick={() => setIsMobileDrawerOpen(true)}
          className="flex-1 flex flex-col items-center justify-center py-1 text-[9.5px] font-medium text-[#8A8A82] hover:text-[#171717] transition min-w-0"
        >
          <Menu className="w-4 h-4 mb-0.5 shrink-0" />
          <span>بیشتر</span>
        </button>
      </nav>

      {/* Whisper-quiet Desktop Balance Footer */}
      <div className="hidden lg:block">
        <StatusBar onOpenBackupManager={() => setIsBackupModalOpen(true)} />
      </div>

      {/* Modals */}
      {isInvoiceModalOpen && (
        <InvoiceModal
          initialType="sales"
          onClose={() => setIsInvoiceModalOpen(false)}
          onSavedAndPrint={(inv) => setQuickPrintInvoice(inv)}
        />
      )}

      {quickPrintInvoice && (
        <InvoicePrintModal
          invoice={quickPrintInvoice}
          onClose={() => setQuickPrintInvoice(null)}
        />
      )}

      {isVoucherModalOpen && <VoucherModal onClose={() => setIsVoucherModalOpen(false)} />}

      {isExpenseModalOpen && <ExpenseModal onClose={() => setIsExpenseModalOpen(false)} />}

      {isBackupModalOpen && <BackupManagerModal onClose={() => setIsBackupModalOpen(false)} />}

      {quickFinanceModalType && (
        <ReceiptPaymentModal
          type={quickFinanceModalType}
          onClose={() => setQuickFinanceModalType(null)}
          onSubmittedForApproval={() => {
            navigateToTab('finance');
          }}
        />
      )}

      <InitialFinancialYearModal isOpen={!settings.financialYear || financialYears.length === 0} />

      {/* Enterprise Keyboard & Numpad Utilities */}
      <NumpadCalculatorModal
        isOpen={isCalculatorOpen}
        focusSignal={calculatorFocusSignal}
        onClose={() => setIsCalculatorOpen(false)}
        targetInputRef={lastFocusedInputRef}
        currency={settings.currency}
      />

      <KeyboardCommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        canAccessSection={canAccessSection}
        canCreate={hasPermission('canCreate')}
        canManageBackup={hasPermission('canManageBackupAndYearEnd')}
        onNavigate={navigateToTab}
        onOpenInvoice={() => setIsInvoiceModalOpen(true)}
        onOpenVoucher={() => setIsVoucherModalOpen(true)}
        onOpenReceipt={() => setQuickFinanceModalType('receipt')}
        onOpenPayment={() => setQuickFinanceModalType('payment')}
        onOpenExpense={() => setIsExpenseModalOpen(true)}
        onOpenBackup={() => setIsBackupModalOpen(true)}
        onOpenCalculator={() => setIsCalculatorOpen(true)}
        onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
        onToggleCurrency={() =>
          updateSettings({ currency: settings.currency === 'تومان' ? 'ریال' : 'تومان' })
        }
        currency={settings.currency}
      />

      <KeyboardShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
        onOpenCalculator={() => setIsCalculatorOpen(true)}
      />

      {showExitHintToast && (
        <div
          role="status"
          className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-xl bg-[#171717]/92 text-white text-xs font-semibold shadow-lg pointer-events-none whitespace-nowrap"
        >
          برای خروج از برنامه، یک‌بار دیگر دکمه بازگشت را بزنید
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <OfflineActivationGate>
      <AuthProvider>
        <AccountingProvider>
          <AccountingApp />
        </AccountingProvider>
      </AuthProvider>
    </OfflineActivationGate>
  );
}
