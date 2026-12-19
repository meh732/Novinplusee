import React, { useState, useEffect } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import {
  Search,
  Plus,
  ShieldCheck,
  Coins,
  FileText,
  ShoppingCart,
  Users,
  CreditCard,
  Maximize2,
  Minimize2,
  Menu,
  Cloud,
  RefreshCw,
  Server,
  Smartphone,
  Monitor,
  Download,
  X,
  CheckCircle2,
  Laptop,
  Database,
  FolderOpen,
  Network,
  Bell,
  BellRing,
  CheckCheck,
  Trash2,
  QrCode,
  SlidersHorizontal,
  ArrowUpRight,
  ArrowDownLeft,
  LogOut,
  UserCheck,
  MessageSquare,
  Calculator,
  Keyboard,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import { getCurrentShamsiDate, toPersianDigits } from '../../utils/dateUtils';
import type { ElectronServerStatus } from '../../vite-env';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { PWAInstallGuideModal } from '../common/PWAStatusAndInstall';
import {
  getNotificationPermissionStatus,
  requestOsNotificationPermission,
  type NotificationPermissionState,
} from '../../utils/notificationService';
import { NAV_TAB_LABELS, type NavTab } from './Sidebar';
import { useAuth } from '../../context/AuthContext';

interface HeaderProps {
  onOpenQuickInvoice: () => void;
  onOpenQuickVoucher: () => void;
  onOpenQuickContact: () => void;
  onOpenQuickExpense: () => void;
  onOpenQuickPayment?: () => void;
  onOpenQuickReceipt?: () => void;
  onOpenBackupManager: () => void;
  onOpenCalculator?: () => void;
  onOpenShortcuts?: () => void;
  onOpenCommandPalette?: () => void;
  onGoBackMenu?: () => void;
  onGoForwardMenu?: () => void;
  onSearchChange: (query: string) => void;
  onToggleMobileMenu?: () => void;
  onNavigate?: (tab: NavTab) => void;
  activeTab: NavTab;
  chatUnreadCount?: number;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenQuickInvoice,
  onOpenQuickVoucher,
  onOpenQuickContact,
  onOpenQuickExpense,
  onOpenQuickPayment,
  onOpenQuickReceipt,
  onOpenBackupManager,
  onOpenCalculator,
  onOpenShortcuts,
  onOpenCommandPalette,
  onGoBackMenu,
  onGoForwardMenu,
  onSearchChange,
  onToggleMobileMenu,
  onNavigate,
  activeTab,
  chatUnreadCount = 0,
}) => {
  const {
    settings,
    updateSettings,
    autoBackupSnapshots,
    serverSyncStatus,
    lastServerSyncTime,
    syncWithServer,
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
    clearNotifications,
    sendTestOsNotification,
  } = useAccounting();
  const { currentUser, hasUsers, logout, hasPermission } = useAuth();

  const {
    isInstalled,
    isIOS,
    hasNativePrompt,
    triggerInstall: triggerNativePwaInstall,
  } = usePWAInstall();

  const [showQuickMenu, setShowQuickMenu] = useState(false);
  const [showUtilitiesMenu, setShowUtilitiesMenu] = useState(false);
  const [showNotificationsPopover, setShowNotificationsPopover] = useState(false);
  const [showPwaGuideModal, setShowPwaGuideModal] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>(() =>
    getNotificationPermissionStatus()
  );
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);
  const [showWindowsModal, setShowWindowsModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const [electronStatus, setElectronStatus] = useState<ElectronServerStatus | null>(null);
  const [remoteUrlInput, setRemoteUrlInput] = useState('');
  const [electronActionMessage, setElectronActionMessage] = useState<string | null>(null);

  useEffect(() => {
    if (window.electronAPI?.isElectron) {
      window.electronAPI
        .getServerStatus()
        .then((st) => {
          setElectronStatus(st);
          if (st.remoteUrl) setRemoteUrlInput(st.remoteUrl);
        })
        .catch(() => {});
    }
  }, [showWindowsModal]);

  const showCopied = (label: string) => {
    setCopiedNotice(label);
    setTimeout(() => setCopiedNotice(null), 2200);
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const handleInstallPWA = async () => {
    if (hasNativePrompt) {
      await triggerNativePwaInstall();
    } else {
      setShowPwaGuideModal(true);
    }
  };

  const handleEnableOsNotifications = async () => {
    const result = await requestOsNotificationPermission();
    setNotifPermission(result);
    if (result === 'granted') {
      await sendTestOsNotification();
      setNotifFeedback('نوتیفیکیشن گوشی و کامپیوتر با موفقیت فعال شد.');
    } else if (result === 'denied') {
      setNotifFeedback('دسترسی اعلان توسط مرورگر مسدود شده است. از تنظیمات مرورگر آن را مجاز کنید.');
    } else {
      setNotifFeedback('برای دریافت اعلان روی موبایل، اپلیکیشن را به صفحه اصلی اضافه (نصب PWA) کنید.');
    }
    setTimeout(() => setNotifFeedback(null), 4500);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchQuery(val);
    onSearchChange(val);
  };

  const toggleCurrency = () => {
    const newCurr = settings.currency === 'تومان' ? 'ریال' : 'تومان';
    updateSettings({ currency: newCurr });
  };

  const closeAllPopovers = () => {
    setShowQuickMenu(false);
    setShowUtilitiesMenu(false);
    setShowNotificationsPopover(false);
  };

  return (
    <header className="no-print bg-white border-b border-[#E5E5DF] sticky top-0 z-30 pt-safe">
      <div className="h-10 sm:h-11 px-2 sm:px-3 flex items-center justify-between gap-2">
        {/* Zone 1: Context & Breadcrumb */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            id="btn-mobile-sidebar-toggle"
            type="button"
            onClick={onToggleMobileMenu}
            aria-label="منوی اصلی"
            className="lg:hidden p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] rounded-lg transition shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>

          <div className="min-w-0 flex items-center gap-1.5">
            {(onGoBackMenu || onGoForwardMenu) && (
              <div className="flex items-center gap-0.5 shrink-0" aria-label="جابه‌جایی بین منوها">
                <button
                  type="button"
                  onClick={onGoBackMenu}
                  aria-label="منوی قبلی"
                  title="منوی قبلی (Alt + →)"
                  className="h-6.5 w-6.5 rounded-md flex items-center justify-center text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] transition"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onGoForwardMenu}
                  aria-label="منوی بعدی"
                  title="منوی بعدی (Alt + ←)"
                  className="h-6.5 w-6.5 rounded-md flex items-center justify-center text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] transition"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <h1 className="hidden sm:block font-bold text-[#171717] text-xs sm:text-[13px] truncate max-w-[160px] sm:max-w-[210px]">
              {settings.companyName || 'حسابداری مِه'}
            </h1>
            <span className="sm:hidden font-bold text-[#171717] text-xs truncate max-w-[110px]">
              {NAV_TAB_LABELS[activeTab]}
            </span>
            <span className="hidden md:inline text-[#D4D4CC] text-xs" aria-hidden="true">/</span>
            <span className="hidden md:inline text-[11px] font-medium text-[#5C5C57] whitespace-nowrap">
              {NAV_TAB_LABELS[activeTab]}
            </span>
          </div>

          <div className="hidden xl:flex items-center gap-1.5 text-[10.5px] text-[#8A8A82] mr-2 pr-2 border-r border-[#E5E5DF] tabular-nums whitespace-nowrap">
            <span>{settings.financialYear ? `سال مالی ${toPersianDigits(settings.financialYear)}` : 'سال مالی تعریف نشده'}</span>
            <span aria-hidden="true">·</span>
            <span>{getCurrentShamsiDate()}</span>
          </div>
        </div>

        {/* Zone 2: Quiet Compact Search Bar */}
        <div className="flex-1 max-w-xs hidden lg:block">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              id="global-search-input"
              data-kb-enter="native"
              value={searchQuery}
              onChange={handleSearch}
              placeholder="جستجوی سریع..."
              className="w-full pl-14 pr-8 py-1 text-[11.5px] bg-[#F4F4F0] hover:bg-[#EFEFEA] focus:bg-white border border-transparent focus:border-[#0F5C52] rounded-lg outline-none transition text-[#171717] placeholder:text-[#8A8A82]"
            />
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                title="فرمان و جستجوی سریع (Ctrl+K یا F8)"
                dir="ltr"
                className="absolute left-1.5 px-1.5 py-0.5 text-[9.5px] font-mono font-semibold text-[#6B6B63] hover:text-[#0F5C52] bg-white/90 border border-[#DFDFD7] rounded transition"
              >
                Ctrl+K
              </button>
            )}
          </div>
        </div>

        {/* Zone 3: Compact Focused Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Numpad Accounting Calculator Shortcut */}
          {onOpenCalculator && (
            <button
              id="btn-header-calculator"
              type="button"
              onClick={onOpenCalculator}
              aria-label="ماشین‌حساب حسابداری"
              title="ماشین‌حساب حسابداری (Alt + Numpad *)"
              className="h-7.5 w-7.5 rounded-lg flex items-center justify-center text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] transition"
            >
              <Calculator className="w-4 h-4" />
            </button>
          )}

          {/* Keyboard & Numpad Shortcuts Guide (Desktop) */}
          {onOpenShortcuts && (
            <button
              id="btn-header-shortcuts"
              type="button"
              onClick={onOpenShortcuts}
              aria-label="راهنمای کلیدهای میانبر کیبورد"
              title="راهنمای کیبورد و نامپد (F1)"
              className="hidden md:flex h-7.5 w-7.5 rounded-lg items-center justify-center text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] transition"
            >
              <Keyboard className="w-4 h-4" />
            </button>
          )}

          {/* Internal Chat Shortcut */}
          {onNavigate && (
            <button
              id="btn-header-chat"
              type="button"
              onClick={() => onNavigate('chat')}
              aria-label="گفتگوی داخلی"
              title="گفتگوی داخلی (پی وی و گروه)"
              className={`relative h-7.5 w-7.5 rounded-lg flex items-center justify-center transition ${
                activeTab === 'chat'
                  ? 'bg-[#ECF5F3] text-[#0F5C52]'
                  : 'text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              {chatUnreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-0.5 rounded-full bg-[#0F5C52] text-white text-[9px] tabular-nums font-bold flex items-center justify-center">
                  {toPersianDigits(chatUnreadCount > 9 ? '9+' : chatUnreadCount)}
                </span>
              )}
            </button>
          )}

          {/* Cartable Notification Bell */}
          <div className="relative">
            <button
              id="btn-cartable-notifications"
              type="button"
              onClick={() => {
                const next = !showNotificationsPopover;
                closeAllPopovers();
                setShowNotificationsPopover(next);
                setNotifPermission(getNotificationPermissionStatus());
              }}
              aria-label="مرکز اعلان کارتابل‌ها"
              title="اعلان کارتابل پرداخت و انبار"
              className={`relative h-7.5 w-7.5 rounded-lg flex items-center justify-center transition ${
                unreadNotificationCount > 0
                  ? 'bg-[#FEF3C7]/70 text-[#92400E] hover:bg-[#FEF3C7]'
                  : 'text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE]'
              }`}
            >
              {unreadNotificationCount > 0 ? (
                <BellRing className="w-4 h-4" />
              ) : (
                <Bell className="w-4 h-4" />
              )}
              {unreadNotificationCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-0.5 rounded-full bg-[#B91C1C] text-white text-[9px] tabular-nums font-bold flex items-center justify-center">
                  {toPersianDigits(unreadNotificationCount > 9 ? '9+' : unreadNotificationCount)}
                </span>
              )}
            </button>

            {showNotificationsPopover && (
              <>
                <div onClick={() => setShowNotificationsPopover(false)} className="fixed inset-0 z-40" />
                <div className="fixed sm:absolute left-2 right-2 sm:right-auto sm:left-0 top-12 sm:top-full sm:mt-1.5 sm:w-96 bg-white rounded-xl shadow-xl border border-[#E5E5DF] z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E5E5DF] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[#171717]">اعلان‌های کارتابل</span>
                      {unreadNotificationCount > 0 && (
                        <span className="text-xs text-[#B45309] font-semibold tabular-nums">
                          · {toPersianDigits(unreadNotificationCount)} خوانده‌نشده
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {notifications.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={markAllNotificationsRead}
                            title="خواندن همه"
                            className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] rounded-lg transition"
                          >
                            <CheckCheck className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={clearNotifications}
                            title="پاک کردن لیست"
                            className="p-1.5 text-[#5C5C57] hover:text-[#B91C1C] hover:bg-[#F2F2EE] rounded-lg transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowNotificationsPopover(false)}
                        className="p-1.5 text-[#5C5C57] hover:text-[#171717] rounded-lg"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* OS Notification Permission Row */}
                  <div className="px-4 py-2.5 bg-[#F7F7F5] border-b border-[#E5E5DF] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#5C5C57]">
                        اعلان گوشی و کامپیوتر:{' '}
                        <strong
                          className={
                            notifPermission === 'granted'
                              ? 'text-[#15803D]'
                              : notifPermission === 'denied'
                              ? 'text-[#B91C1C]'
                              : 'text-[#B45309]'
                          }
                        >
                          {notifPermission === 'granted'
                            ? 'فعال'
                            : notifPermission === 'denied'
                            ? 'مسدود شده'
                            : notifPermission === 'unsupported'
                            ? 'نیاز به نصب اپ'
                            : 'غیرفعال'}
                        </strong>
                      </span>

                      {notifPermission === 'granted' ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await sendTestOsNotification();
                            setNotifFeedback('اعلان آزمایشی ارسال شد.');
                            setTimeout(() => setNotifFeedback(null), 3000);
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-[#EFEFEA] text-[#171717] border border-[#D4D4CC] rounded-lg font-medium transition"
                        >
                          تست اعلان
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleEnableOsNotifications}
                          className="px-3 py-1 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-medium transition"
                        >
                          فعال‌سازی
                        </button>
                      )}
                    </div>
                    {notifFeedback && (
                      <div className="text-[11px] text-[#0F5C52] font-medium">{notifFeedback}</div>
                    )}
                  </div>

                  {/* Feed */}
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#EFEFEA]">
                    {notifications.length === 0 ? (
                      <div className="py-10 px-4 text-center text-xs text-[#8A8A82]">
                        هنوز اعلانی برای کارتابل پرداخت یا انبار ثبت نشده است.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            markNotificationRead(n.id);
                            if (onNavigate) onNavigate(n.targetTab);
                            setShowNotificationsPopover(false);
                          }}
                          className={`w-full text-right px-4 py-3 hover:bg-[#F7F7F5] transition flex items-start gap-3 ${
                            !n.read ? 'bg-[#FDFBF5]' : 'bg-white'
                          }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                              n.category === 'cheque_due'
                                ? 'bg-[#FEF3C7] text-[#B45309]'
                                : 'bg-[#F2F2EE] text-[#0F5C52]'
                            }`}
                          >
                            {n.category === 'warehouse_dispatch' || n.category === 'dispatch_bijak' ? (
                              <QrCode className="w-4 h-4" />
                            ) : n.category === 'cheque_due' ? (
                              <Bell className="w-4 h-4" />
                            ) : (
                              <ShieldCheck className="w-4 h-4" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-xs text-[#171717] truncate">
                                {n.title}
                              </span>
                              {!n.read && (
                                <span className="text-[10px] font-semibold text-[#B45309] shrink-0">
                                  جدید
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#5C5C57] mt-0.5 leading-relaxed">
                              {n.body}
                            </p>
                            <div className="text-[10px] text-[#8A8A82] tabular-nums mt-1">
                              {n.createdAt}
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Calm Utilities Menu (Sync, Currency, Backup, PWA Install, Windows, Fullscreen) */}
          <div className="relative">
            <button
              id="btn-header-utilities"
              type="button"
              onClick={() => {
                const next = !showUtilitiesMenu;
                closeAllPopovers();
                setShowUtilitiesMenu(next);
              }}
              aria-label="ابزارها و همگام‌سازی"
              title="ابزارهای سیستم، پشتیبان‌گیری و نصب"
              className="h-7.5 px-2 rounded-lg flex items-center gap-1 text-[11.5px] font-medium text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] transition"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline whitespace-nowrap">ابزارها</span>
            </button>

            {showUtilitiesMenu && (
              <>
                <div onClick={() => setShowUtilitiesMenu(false)} className="fixed inset-0 z-40" />
                <div className="fixed sm:absolute left-2 right-2 sm:right-auto sm:left-0 top-12 sm:top-full sm:mt-1.5 sm:w-72 bg-white rounded-xl shadow-xl border border-[#E5E5DF] py-1.5 z-50 text-xs">
                  <div className="px-3.5 py-2 border-b border-[#EFEFEA] flex items-center justify-between">
                    <span className="font-semibold text-[#171717]">ابزارهای سریع سیستم</span>
                    <span className="text-[11px] text-[#8A8A82]">واحد: {settings.currency}</span>
                  </div>

                  <div className="p-1.5 space-y-0.5">
                    <button
                      id="btn-server-sync-status"
                      type="button"
                      onClick={async () => {
                        await syncWithServer();
                        setShowUtilitiesMenu(false);
                      }}
                      className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-center justify-between transition"
                    >
                      <span className="flex items-center gap-2.5 text-[#262624] font-medium">
                        {serverSyncStatus === 'syncing' ? (
                          <RefreshCw className="w-4 h-4 text-[#B45309] animate-spin" />
                        ) : serverSyncStatus === 'synced' ? (
                          <Cloud className="w-4 h-4 text-[#15803D]" />
                        ) : (
                          <Server className="w-4 h-4 text-[#B91C1C]" />
                        )}
                        <span>همگام‌سازی دیتابیس</span>
                      </span>
                      <span className="text-[11px] text-[#8A8A82]">
                        {serverSyncStatus === 'synced'
                          ? lastServerSyncTime || 'همگام'
                          : serverSyncStatus === 'syncing'
                          ? 'در حال اتصال'
                          : 'آفلاین'}
                      </span>
                    </button>

                    {hasPermission('canManageBackupAndYearEnd') && (
                      <button
                        id="btn-open-backup-manager"
                        type="button"
                        onClick={() => {
                          setShowUtilitiesMenu(false);
                          onOpenBackupManager();
                        }}
                        className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-center justify-between transition"
                      >
                        <span className="flex items-center gap-2.5 text-[#262624] font-medium">
                          <ShieldCheck className="w-4 h-4 text-[#0F5C52]" />
                          <span>پشتیبان PostgreSQL (.sql)</span>
                        </span>
                        <span className="text-[11px] text-[#8A8A82] tabular-nums">
                          {toPersianDigits(autoBackupSnapshots.length)} نسخه
                        </span>
                      </button>
                    )}

                    {currentUser ? (
                      <div className="my-1 pt-1 border-t border-[#EFEFEA] space-y-0.5">
                        <div className="px-3 py-1.5 flex items-center justify-between text-[11px] text-[#5C5C57]">
                          <span className="flex items-center gap-1.5 font-semibold text-[#171717]">
                            <UserCheck className="w-3.5 h-3.5 text-[#0F5C52]" />
                            <span>{currentUser.fullName}</span>
                          </span>
                          <span className="font-mono text-[10px]">@{currentUser.username}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setShowUtilitiesMenu(false);
                            void logout();
                          }}
                          className="w-full text-right px-3 py-2 rounded-xl hover:bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-between transition font-semibold"
                        >
                          <span className="flex items-center gap-2">
                            <LogOut className="w-4 h-4" />
                            <span>خروج از حساب کاربری</span>
                          </span>
                        </button>
                      </div>
                    ) : !hasUsers && onNavigate ? (
                      <button
                        type="button"
                        onClick={() => {
                          setShowUtilitiesMenu(false);
                          onNavigate('users_audit');
                        }}
                        className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-between transition font-semibold"
                      >
                        <span className="flex items-center gap-2">
                          <Users className="w-4 h-4" />
                          <span>تعریف کاربران و رمز عبور</span>
                        </span>
                        <span className="text-[10px]">امنیت</span>
                      </button>
                    ) : null}

                    <button
                      id="btn-toggle-currency"
                      type="button"
                      onClick={toggleCurrency}
                      className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-center justify-between transition"
                    >
                      <span className="flex items-center gap-2.5 text-[#262624] font-medium">
                        <Coins className="w-4 h-4 text-[#5C5C57]" />
                        <span>تغییر واحد پول</span>
                      </span>
                      <span className="text-[11px] font-semibold text-[#0F5C52]">
                        {settings.currency} ⇄ {settings.currency === 'تومان' ? 'ریال' : 'تومان'}
                      </span>
                    </button>

                    {onOpenCalculator && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowUtilitiesMenu(false);
                          onOpenCalculator();
                        }}
                        className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-center justify-between transition"
                      >
                        <span className="flex items-center gap-2.5 text-[#262624] font-medium">
                          <Calculator className="w-4 h-4 text-[#0F5C52]" />
                          <span>ماشین‌حساب حسابداری</span>
                        </span>
                        <span dir="ltr" className="hidden sm:inline text-[10.5px] font-mono text-[#8A8A82]">
                          Alt+*
                        </span>
                      </button>
                    )}

                    {onOpenShortcuts && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowUtilitiesMenu(false);
                          onOpenShortcuts();
                        }}
                        className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-center justify-between transition"
                      >
                        <span className="flex items-center gap-2.5 text-[#262624] font-medium">
                          <Keyboard className="w-4 h-4 text-[#5C5C57]" />
                          <span>راهنمای کیبورد و نامپد</span>
                        </span>
                        <span dir="ltr" className="hidden sm:inline text-[10.5px] font-mono text-[#8A8A82]">
                          F1
                        </span>
                      </button>
                    )}

                    {!isInstalled && (
                      <button
                        id="btn-install-pwa"
                        type="button"
                        onClick={() => {
                          setShowUtilitiesMenu(false);
                          void handleInstallPWA();
                        }}
                        className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-center justify-between transition"
                      >
                        <span className="flex items-center gap-2.5 text-[#262624] font-medium">
                          <Smartphone className="w-4 h-4 text-[#0F5C52]" />
                          <span>نصب روی گوشی / دسکتاپ</span>
                        </span>
                        <span className="text-[11px] text-[#8A8A82]">PWA</span>
                      </button>
                    )}

                    <button
                      id="btn-download-windows-client"
                      type="button"
                      onClick={() => {
                        setShowUtilitiesMenu(false);
                        setShowWindowsModal(true);
                      }}
                      className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-center justify-between transition"
                    >
                      <span className="flex items-center gap-2.5 text-[#262624] font-medium">
                        <Monitor className="w-4 h-4 text-[#5C5C57]" />
                        <span>دانلود نسخه ویندوز</span>
                      </span>
                      <span className="text-[11px] text-[#8A8A82]">Setup / EXE</span>
                    </button>

                    <button
                      id="btn-toggle-fullscreen"
                      type="button"
                      onClick={() => {
                        toggleFullscreen();
                        setShowUtilitiesMenu(false);
                      }}
                      className="hidden sm:flex w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] items-center justify-between transition"
                    >
                      <span className="flex items-center gap-2.5 text-[#262624] font-medium">
                        {isFullscreen ? (
                          <Minimize2 className="w-4 h-4 text-[#5C5C57]" />
                        ) : (
                          <Maximize2 className="w-4 h-4 text-[#5C5C57]" />
                        )}
                        <span>{isFullscreen ? 'خروج از تمام‌صفحه' : 'نمایش تمام‌صفحه'}</span>
                      </span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Single Primary Action CTA */}
          {hasPermission('canCreate') && (
          <div className="relative">
            <button
              id="btn-quick-create"
              type="button"
              onClick={() => {
                const next = !showQuickMenu;
                closeAllPopovers();
                setShowQuickMenu(next);
              }}
              className="h-7.5 px-2.5 text-[11.5px] font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg flex items-center gap-1 transition whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>ثبت جدید</span>
            </button>

            {showQuickMenu && (
              <>
                <div onClick={() => setShowQuickMenu(false)} className="fixed inset-0 z-40" />
                <div
                  id="dropdown-quick-create"
                  className="absolute left-0 mt-1.5 w-60 bg-white rounded-xl shadow-xl border border-[#E5E5DF] p-1 z-50 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onOpenQuickInvoice();
                      setShowQuickMenu(false);
                    }}
                    className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-start justify-between gap-2 transition"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <ShoppingCart className="w-4 h-4 text-[#0F5C52] mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold text-[#171717]">فاکتور فروش یا خرید</div>
                        <div className="text-[11px] text-[#8A8A82]">ثبت اقلام، تسویه و سند خودکار</div>
                      </div>
                    </div>
                    <kbd dir="ltr" className="hidden sm:inline-block px-1 py-0.5 text-[9.5px] font-mono text-[#8A8A82] bg-[#F7F7F5] border border-[#E5E5DF] rounded shrink-0">
                      F2
                    </kbd>
                  </button>

                  {onOpenQuickPayment && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenQuickPayment();
                        setShowQuickMenu(false);
                      }}
                      className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-start justify-between gap-2 transition"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <ArrowUpRight className="w-4 h-4 text-[#B91C1C] mt-0.5 shrink-0" />
                        <div>
                          <div className="font-semibold text-[#171717]">ثبت پرداخت وجه</div>
                          <div className="text-[11px] text-[#8A8A82]">ارسال به کارتابل تایید مدیریت</div>
                        </div>
                      </div>
                      <kbd dir="ltr" className="hidden sm:inline-block px-1 py-0.5 text-[9.5px] font-mono text-[#8A8A82] bg-[#F7F7F5] border border-[#E5E5DF] rounded shrink-0">
                        F6
                      </kbd>
                    </button>
                  )}

                  {onOpenQuickReceipt && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenQuickReceipt();
                        setShowQuickMenu(false);
                      }}
                      className="w-full text-right px-3 py-2.5 rounded-xl hover:bg-[#F4F4F0] flex items-start justify-between gap-2 transition"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <ArrowDownLeft className="w-4 h-4 text-[#15803D] mt-0.5 shrink-0" />
                        <div>
                          <div className="font-semibold text-[#171717]">دریافت وجه</div>
                          <div className="text-[11px] text-[#8A8A82]">واریز به حساب بانکی یا صندوق</div>
                        </div>
                      </div>
                      <kbd dir="ltr" className="hidden sm:inline-block px-1 py-0.5 text-[9.5px] font-mono text-[#8A8A82] bg-[#F7F7F5] border border-[#E5E5DF] rounded shrink-0">
                        F4
                      </kbd>
                    </button>
                  )}

                  <div className="my-1 border-t border-[#EFEFEA]" />

                  <button
                    type="button"
                    onClick={() => {
                      onOpenQuickVoucher();
                      setShowQuickMenu(false);
                    }}
                    className="w-full text-right px-3 py-2 rounded-xl hover:bg-[#F4F4F0] flex items-center justify-between gap-2 text-[#262624] font-medium transition"
                  >
                    <span className="flex items-center gap-2.5">
                      <FileText className="w-4 h-4 text-[#5C5C57]" />
                      <span>سند حسابداری دستی</span>
                    </span>
                    <kbd dir="ltr" className="hidden sm:inline-block px-1 py-0.5 text-[9.5px] font-mono text-[#8A8A82] bg-[#F7F7F5] border border-[#E5E5DF] rounded shrink-0">
                      F3
                    </kbd>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onOpenQuickExpense();
                      setShowQuickMenu(false);
                    }}
                    className="w-full text-right px-3 py-2 rounded-xl hover:bg-[#F4F4F0] flex items-center justify-between gap-2 text-[#262624] font-medium transition"
                  >
                    <span className="flex items-center gap-2.5">
                      <CreditCard className="w-4 h-4 text-[#5C5C57]" />
                      <span>ثبت هزینه جدید</span>
                    </span>
                    <kbd dir="ltr" className="hidden sm:inline-block px-1 py-0.5 text-[9.5px] font-mono text-[#8A8A82] bg-[#F7F7F5] border border-[#E5E5DF] rounded shrink-0">
                      F7
                    </kbd>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onOpenQuickContact();
                      setShowQuickMenu(false);
                    }}
                    className="w-full text-right px-3 py-2 rounded-xl hover:bg-[#F4F4F0] flex items-center gap-2.5 text-[#262624] font-medium transition"
                  >
                    <Users className="w-4 h-4 text-[#5C5C57]" />
                    <span>تعریف شخص یا مشتری</span>
                  </button>
                </div>
              </>
            )}
          </div>
          )}
        </div>
      </div>

      {/* Windows Client Download & Setup Modal (Clean White Editorial Style) */}
      {showWindowsModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-neutral-950/45 backdrop-blur-[2px]">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[#E5E5DF] max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden pb-safe">
            <div className="px-5 py-4 border-b border-[#E5E5DF] flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base text-[#171717]">نسخه ویندوز و شبکه داخلی</h3>
                <p className="text-xs text-[#5C5C57] mt-0.5">
                  دانلود کلاینت، سرور مستقل ویندوز یا نصب تحت مرورگر
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWindowsModal(false)}
                className="p-2 text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] rounded-lg transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-[#3F3F3B] overflow-y-auto flex-1">
              {copiedNotice && (
                <div className="p-2.5 bg-[#ECF5F3] border border-[#0F5C52]/20 text-[#0F5C52] rounded-xl font-medium flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{copiedNotice}</span>
                </div>
              )}

              {electronStatus && (
                <div className="p-4 bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-[#171717]">
                      <Database className="w-4 h-4 text-[#0F5C52]" />
                      <span>سرور یکپارچه الکترون</span>
                    </div>
                    <span className="text-[11px] font-semibold text-[#0F5C52]">
                      {electronStatus.mode === 'server' ? 'حالت سرور شبکه' : 'حالت کلاینت متصل'}
                    </span>
                  </div>

                  {electronStatus.lanUrls.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-[#5C5C57] flex items-center gap-1">
                        <Network className="w-3.5 h-3.5" />
                        <span>آدرس اتصال سایر سیستم‌ها در شبکه:</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {electronStatus.lanUrls.map((url) => (
                          <button
                            key={url}
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(url);
                              showCopied(`آدرس شبکه ${url} کپی شد.`);
                            }}
                            className="font-mono text-[11px] px-2.5 py-1 bg-white text-[#171717] border border-[#D4D4CC] rounded-lg hover:border-[#0F5C52]"
                          >
                            {url}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.electronAPI) return;
                        const st = await window.electronAPI.switchMode('server', '');
                        setElectronStatus(st);
                        setElectronActionMessage('به حالت سرور مرکزی شبکه تغییر یافت.');
                      }}
                      className={`px-3 py-1.5 rounded-lg font-medium text-[11px] transition ${
                        electronStatus.mode === 'server'
                          ? 'bg-[#0F5C52] text-white'
                          : 'bg-white border border-[#D4D4CC] text-[#262624]'
                      }`}
                    >
                      اجرا به عنوان سرور شبکه
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.electronAPI) return;
                        await window.electronAPI.openDataDirectory();
                      }}
                      className="px-3 py-1.5 rounded-lg font-medium text-[11px] bg-white border border-[#D4D4CC] text-[#262624] flex items-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[#5C5C57]" />
                      <span>پوشه دیتابیس</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={remoteUrlInput}
                      onChange={(e) => setRemoteUrlInput(e.target.value)}
                      placeholder="http://192.168.1.100:3000"
                      className="ledger-input font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.electronAPI || !remoteUrlInput.trim()) return;
                        const st = await window.electronAPI.connectRemoteServer(remoteUrlInput.trim());
                        setElectronStatus(st);
                        setElectronActionMessage(`متصل به ${remoteUrlInput.trim()}`);
                      }}
                      className="px-3.5 py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-medium text-[11px] whitespace-nowrap"
                    >
                      اتصال
                    </button>
                  </div>

                  {electronActionMessage && (
                    <div className="text-[11px] font-medium text-[#0F5C52]">{electronActionMessage}</div>
                  )}
                </div>
              )}

              <div className="divide-y divide-[#EFEFEA] border border-[#E5E5DF] rounded-xl overflow-hidden">
                <div className="p-3.5 flex items-center justify-between gap-3 bg-white">
                  <div>
                    <div className="font-semibold text-[#171717]">فایل کلاینت ویندوز (EXE)</div>
                    <div className="text-[11px] text-[#8A8A82] mt-0.5">
                      سبک و سریع برای اتصال سیستم‌های دیگر به سرور
                    </div>
                  </div>
                  <a
                    href="/download/exe"
                    download="Hesabdari-Meh-Client.exe"
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white font-medium rounded-xl transition shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>دانلود</span>
                  </a>
                </div>

                <div className="p-3.5 flex items-center justify-between gap-3 bg-white">
                  <div>
                    <div className="font-semibold text-[#171717]">بسته سرور مستقل ویندوز</div>
                    <div className="text-[11px] text-[#8A8A82] mt-0.5">
                      اجرای کامل با دیتابیس داخلی روی سیستم اصلی
                    </div>
                  </div>
                  <a
                    href="/download/server"
                    download="Hesabdari-Meh-Standalone-Server.zip"
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#F4F4F0] hover:bg-[#E8E8E2] text-[#171717] font-medium rounded-xl transition shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>دانلود ZIP</span>
                  </a>
                </div>

                <div className="p-3.5 flex items-center justify-between gap-3 bg-white">
                  <div>
                    <div className="font-semibold text-[#171717]">بسته کلاینت با میانبر دسکتاپ</div>
                    <div className="text-[11px] text-[#8A8A82] mt-0.5">
                      همراه با اسکریپت ساخت خودکار آیکون روی دسکتاپ
                    </div>
                  </div>
                  <a
                    href="/download/client"
                    download="Hesabdari-Meh-Client.zip"
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#F4F4F0] hover:bg-[#E8E8E2] text-[#171717] font-medium rounded-xl transition shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>دانلود ZIP</span>
                  </a>
                </div>

                <div className="p-3.5 flex items-center justify-between gap-3 bg-white">
                  <div className="flex items-center gap-2.5">
                    <Laptop className="w-4 h-4 text-[#0F5C52] shrink-0" />
                    <div>
                      <div className="font-semibold text-[#171717]">نصب به عنوان وب‌اپلیکیشن (PWA)</div>
                      <div className="text-[11px] text-[#8A8A82]">بدون نیاز به فایل نصبی در کروم یا اج</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowWindowsModal(false);
                      void handleInstallPWA();
                    }}
                    className="px-3 py-2 bg-[#F4F4F0] hover:bg-[#E8E8E2] text-[#171717] font-medium rounded-xl transition shrink-0"
                  >
                    نصب اپ
                  </button>
                </div>
              </div>

              <div className="p-3 bg-[#F7F7F5] rounded-xl text-[11px] text-[#5C5C57] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[#262624]">لینک دانلود برای سایر سیستم‌ها:</div>
                  <div className="font-mono text-[#0F5C52] truncate mt-0.5">
                    {window.location.origin}/download/windows
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(`${window.location.origin}/download/windows`);
                    showCopied('لینک دانلود کپی شد.');
                  }}
                  className="px-3 py-1.5 bg-white border border-[#D4D4CC] rounded-lg font-medium text-[#171717] hover:border-[#0F5C52] transition shrink-0"
                >
                  کپی لینک
                </button>
              </div>
            </div>

            <div className="px-5 py-3 bg-[#FBFBF9] border-t border-[#E5E5DF] flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowWindowsModal(false)}
                className="px-4 py-2 bg-[#F2F2EE] hover:bg-[#E5E5DF] text-[#171717] font-medium rounded-xl text-xs transition"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PWA Install Guide Modal */}
      <PWAInstallGuideModal
        isOpen={showPwaGuideModal}
        onClose={() => setShowPwaGuideModal(false)}
        isIOS={isIOS}
        hasNativePrompt={hasNativePrompt}
        onTriggerNativeInstall={triggerNativePwaInstall}
      />
    </header>
  );
};
