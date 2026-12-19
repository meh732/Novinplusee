import React from 'react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  Receipt,
  Network,
  Users,
  Landmark,
  Package,
  Warehouse,
  FileCheck2,
  ArrowDownCircle,
  BarChart3,
  Settings,
  Coins,
  X,
  DatabaseBackup,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  MessageSquare,
  Layers,
} from 'lucide-react';
import { toPersianDigits } from '../../utils/dateUtils';
import { useAuth } from '../../context/AuthContext';
import type { AppSectionKey } from '../../types/accounting';

export type NavTab =
  | 'dashboard'
  | 'finance'
  | 'cheques'
  | 'invoices'
  | 'vouchers'
  | 'accounts'
  | 'contacts'
  | 'banks'
  | 'products'
  | 'warehouses'
  | 'expenses'
  | 'reports'
  | 'weaving'
  | 'chat'
  | 'settings'
  | 'users_audit';

export const SIDEBAR_NAV_ORDER: NavTab[] = [
  'dashboard',
  'finance',
  'invoices',
  'warehouses',
  'cheques',
  'vouchers',
  'expenses',
  'banks',
  'contacts',
  'products',
  'accounts',
  'reports',
  'weaving',
  'chat',
  'users_audit',
  'settings',
];

export const NAV_TAB_LABELS: Record<NavTab, string> = {
  dashboard: 'داشبورد',
  finance: 'امور مالی و تایید پرداخت',
  cheques: 'عملیات و دفتر چک',
  invoices: 'خرید و فروش',
  vouchers: 'اسناد حسابداری',
  accounts: 'کدینگ حساب‌ها',
  contacts: 'اشخاص و طرف‌حساب‌ها',
  banks: 'بانک و صندوق',
  products: 'کالا و خدمات',
  warehouses: 'انبارداری و حواله',
  expenses: 'هزینه‌ها',
  reports: 'گزارش‌ها و ترازها',
  weaving: 'مدیریت نخ و بافندگی',
  chat: 'گفتگوی داخلی',
  settings: 'تنظیمات',
  users_audit: 'کاربران و عملکرد',
};

export function navTabToSectionKey(tab: NavTab): AppSectionKey {
  if (tab === 'finance') return 'financial_ops';
  if (tab === 'vouchers' || tab === 'accounts' || tab === 'cheques') return 'accounting';
  if (tab === 'weaving') return 'reports';
  if (tab === 'chat') return 'dashboard';
  return tab;
}

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  invoicesCount: number;
  vouchersCount: number;
  contactsCount: number;
  productsCount: number;
  chequesCount?: number;
  pendingPaymentApprovalsCount?: number;
  dispatchCount?: number;
  chatUnreadCount?: number;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
  onOpenBackupManager?: () => void;
  onOpenCustomizeBottomNav?: () => void;
  currency?: string;
  onToggleCurrency?: () => void;
}

interface MenuItem {
  id: NavTab;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
  attentionText?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  invoicesCount,
  vouchersCount,
  contactsCount,
  productsCount,
  chequesCount,
  pendingPaymentApprovalsCount = 0,
  dispatchCount = 0,
  chatUnreadCount = 0,
  isOpenMobile = false,
  onCloseMobile,
  onOpenBackupManager,
  onOpenCustomizeBottomNav,
  currency,
  onToggleCurrency,
}) => {
  const { canAccessSection } = useAuth();

  const rawGroups: { label: string; items: MenuItem[] }[] = [
    {
      label: 'عملیات روزانه',
      items: [
        { id: 'dashboard', title: 'داشبورد', icon: LayoutDashboard },
        {
          id: 'finance',
          title: 'امور مالی و تایید پرداخت',
          icon: Coins,
          attentionText:
            pendingPaymentApprovalsCount > 0
              ? `${toPersianDigits(pendingPaymentApprovalsCount)} منتظر`
              : undefined,
        },
        { id: 'invoices', title: 'خرید و فروش (فاکتورها)', icon: Receipt, count: invoicesCount },
        {
          id: 'warehouses',
          title: 'انبارداری و حواله',
          icon: Warehouse,
          attentionText:
            dispatchCount > 0 ? `${toPersianDigits(dispatchCount)} حواله` : undefined,
        },
      ],
    },
    {
      label: 'دفاتر و حسابداری',
      items: [
        { id: 'cheques', title: 'عملیات و دفتر چک', icon: FileCheck2, count: chequesCount },
        { id: 'vouchers', title: 'اسناد حسابداری', icon: FileSpreadsheet, count: vouchersCount },
        { id: 'expenses', title: 'ثبت هزینه‌ها', icon: ArrowDownCircle },
        { id: 'banks', title: 'بانک، صندوق و کارتخوان', icon: Landmark },
        { id: 'contacts', title: 'اشخاص و طرف‌حساب‌ها', icon: Users, count: contactsCount },
      ],
    },
    {
      label: 'پایه و گزارش‌ها',
      items: [
        { id: 'products', title: 'کالا و خدمات', icon: Package, count: productsCount },
        { id: 'accounts', title: 'کدینگ سرفصل‌ها', icon: Network },
        { id: 'reports', title: 'گزارش‌ها و ترازها', icon: BarChart3 },
        { id: 'weaving', title: 'مدیریت نخ و بافندگی', icon: Layers },
        {
          id: 'chat',
          title: 'گفتگوی داخلی',
          icon: MessageSquare,
          attentionText:
            chatUnreadCount > 0 ? `${toPersianDigits(chatUnreadCount)} جدید` : undefined,
        },
        { id: 'users_audit', title: 'کاربران و عملکرد', icon: ShieldCheck },
        { id: 'settings', title: 'تنظیمات شرکت', icon: Settings },
      ],
    },
  ];

  const groups = rawGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => item.id === 'chat' || canAccessSection(navTabToSectionKey(item.id))
      ),
    }))
    .filter((group) => group.items.length > 0);

  const handleItemClick = (id: NavTab) => {
    onSelectTab(id);
    if (onCloseMobile) {
      onCloseMobile();
    }
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpenMobile && (
        <div
          onClick={onCloseMobile}
          className="no-print fixed inset-0 bg-neutral-950/40 backdrop-blur-[2px] z-40 lg:hidden transition-opacity"
        />
      )}

      <aside
        className={`no-print w-56 lg:w-48 xl:w-52 bg-[#FBFBF9] text-[#262624] flex flex-col shrink-0 border-l border-[#E5E5DF] select-none transition-transform duration-200 ease-out z-50 fixed inset-y-0 right-0 lg:static lg:translate-x-0 ${
          isOpenMobile ? 'translate-x-0 shadow-2xl' : 'translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Ultra-Compact Brand Rail Header */}
        <div className="h-10 sm:h-11 px-3 border-b border-[#E5E5DF] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-md bg-[#0F5C52] text-white flex items-center justify-center font-extrabold text-[11px] shrink-0">
              مَه
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#171717] truncate">حسابداری مَه</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="بستن منو"
            className="lg:hidden p-1 text-[#5C5C57] hover:text-[#171717] rounded-lg hover:bg-[#EFEFEA] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact Grouped Navigation (ArrowUp/ArrowDown keyboard-friendly) */}
        <nav
          className="flex-1 py-2 px-2 space-y-2.5 overflow-y-auto"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
            const buttons = Array.from(
              e.currentTarget.querySelectorAll('button[id^="nav-tab-"]')
            ) as HTMLButtonElement[];
            if (buttons.length === 0) return;
            const currentIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (currentIdx === -1) return;
            e.preventDefault();
            let nextIdx = currentIdx;
            if (e.key === 'ArrowDown') nextIdx = (currentIdx + 1) % buttons.length;
            else if (e.key === 'ArrowUp') nextIdx = (currentIdx - 1 + buttons.length) % buttons.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = buttons.length - 1;
            buttons[nextIdx]?.focus();
          }}
        >
          {groups.map((group) => (
            <div key={group.label}>
              <div className="px-2 mb-0.5 text-[10px] font-medium text-[#8A8A82]">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;

                  return (
                    <button
                      key={item.id}
                      id={`nav-tab-${item.id}`}
                      type="button"
                      onClick={() => handleItemClick(item.id)}
                      className={`w-full flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg text-[12px] transition-colors ${
                        isActive
                          ? 'bg-[#ECF5F3] text-[#0F5C52] font-semibold'
                          : 'text-[#3F3F3B] hover:bg-[#F1F1EC] hover:text-[#171717] font-medium'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive ? 'text-[#0F5C52]' : 'text-[#8A8A82]'
                          }`}
                        />
                        <span className="truncate whitespace-nowrap">{item.title}</span>
                      </span>

                      {item.attentionText ? (
                        <span className="text-[10px] font-semibold text-[#B45309] tabular-nums shrink-0 whitespace-nowrap">
                          {item.attentionText}
                        </span>
                      ) : item.count !== undefined && item.count > 0 ? (
                        <span className="text-[10px] text-[#8A8A82] tabular-nums shrink-0">
                          {toPersianDigits(item.count)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Quiet Mobile Quick Utilities Footer */}
        {(onOpenBackupManager || onToggleCurrency || onOpenCustomizeBottomNav) && (
          <div className="lg:hidden p-2 border-t border-[#E5E5DF] bg-[#F5F5F1] pb-safe space-y-1.5">
            {onOpenCustomizeBottomNav && (
              <button
                type="button"
                onClick={() => {
                  onCloseMobile?.();
                  onOpenCustomizeBottomNav();
                }}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-[#ECF5F3] border border-[#0F5C52]/20 text-[#0F5C52] text-xs font-semibold hover:bg-[#E1F0ED] transition"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>شخصی‌سازی نوار پایین موبایل</span>
              </button>
            )}
            {(onOpenBackupManager || (onToggleCurrency && currency)) && (
              <div className="flex items-center gap-2">
                {onOpenBackupManager && (
                  <button
                    type="button"
                    onClick={() => {
                      onCloseMobile?.();
                      onOpenBackupManager();
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-white border border-[#E5E5DF] text-[#262624] text-xs font-medium hover:bg-[#F2F2EE] transition"
                  >
                    <DatabaseBackup className="w-3.5 h-3.5 text-[#0F5C52]" />
                    <span>پشتیبان‌گیری</span>
                  </button>
                )}
                {onToggleCurrency && currency && (
                  <button
                    type="button"
                    onClick={onToggleCurrency}
                    className="flex items-center justify-center gap-1 py-2 px-3 rounded-lg bg-white border border-[#E5E5DF] text-[#262624] text-xs font-medium hover:bg-[#F2F2EE] transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#5C5C57]" />
                    <span>{currency}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
};
