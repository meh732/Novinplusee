import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Users,
  Activity,
  Lock,
  Edit3,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Search,
  RefreshCw,
  FileSpreadsheet,
  Printer,
  X,
  Eye,
  EyeOff,
  KeyRound,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAccounting } from '../../context/AccountingContext';
import {
  AppSectionKey,
  AppUserPermissions,
  AppUserProfile,
  AppUserRole,
  AuditActionType,
  UserAuditLogEntry,
} from '../../types/accounting';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import { exportStructuredExcel, exportStructuredPdf } from '../../utils/reportExportUtils';
import { getCurrentShamsiDate } from '../../utils/dateUtils';

const SECTION_LABELS: { key: AppSectionKey; label: string }[] = [
  { key: 'dashboard', label: 'داشبورد' },
  { key: 'invoices', label: 'فاکتور فروش و خرید' },
  { key: 'warehouses', label: 'انبار، بارکد و حواله خروج' },
  { key: 'expenses', label: 'هزینه‌ها' },
  { key: 'financial_ops', label: 'دریافت، پرداخت و دفتر چک' },
  { key: 'contacts', label: 'اشخاص و طرف‌حساب‌ها' },
  { key: 'banks', label: 'بانک‌ها و صندوق‌ها' },
  { key: 'products', label: 'کالا و پارچه‌ها' },
  { key: 'accounting', label: 'اسناد حسابداری و کدینگ' },
  { key: 'reports', label: 'گزارش‌های مالی و بدهکاران' },
  { key: 'settings', label: 'تنظیمات و سال مالی' },
  { key: 'users_audit', label: 'مدیریت کاربران و عملکرد' },
];

const ROLE_LABELS: Record<AppUserRole, string> = {
  admin: 'مدیر کل (دسترسی کامل)',
  accountant: 'حسابدار',
  warehouse: 'انباردار',
  warehouse_clerk: 'مسئول انبار',
  sales: 'فروشنده',
  viewer: 'مشاهده‌گر (فقط خواندنی)',
  custom: 'دسترسی سفارشی',
};

const ACTION_LABELS: Record<AuditActionType, string> = {
  create: 'ثبت جدید',
  update: 'ویرایش',
  delete: 'حذف',
  approve: 'تایید نهایی',
  reject: 'رد درخواست',
  login: 'ورود',
  logout: 'خروج',
  backup: 'بکاپ SQL',
  restore: 'بازیابی SQL',
  year_close: 'بستن سال مالی',
  user_manage: 'مدیریت کاربر',
  export: 'خروجی گزارش',
  other: 'سایر عملیات',
};

function getPresetPermissions(role: AppUserRole): AppUserPermissions {
  if (role === 'admin') {
    return {
      sections: SECTION_LABELS.map((s) => s.key),
      canCreate: true,
      canEdit: true,
      canDelete: true,
      canApprovePayments: true,
      canManageWarehouses: true,
      canExportReports: true,
      canManageUsers: true,
      canManageBackupAndYearEnd: true,
    };
  }
  if (role === 'accountant') {
    return {
      sections: ['dashboard', 'invoices', 'expenses', 'financial_ops', 'contacts', 'banks', 'products', 'accounting', 'reports'],
      canCreate: true,
      canEdit: true,
      canDelete: false,
      canApprovePayments: false,
      canManageWarehouses: false,
      canExportReports: true,
      canManageUsers: false,
      canManageBackupAndYearEnd: false,
    };
  }
  if (role === 'warehouse') {
    return {
      sections: ['dashboard', 'warehouses', 'products'],
      canCreate: true,
      canEdit: true,
      canDelete: false,
      canApprovePayments: false,
      canManageWarehouses: true,
      canExportReports: true,
      canManageUsers: false,
      canManageBackupAndYearEnd: false,
    };
  }
  if (role === 'sales') {
    return {
      sections: ['dashboard', 'invoices', 'contacts', 'products', 'warehouses'],
      canCreate: true,
      canEdit: false,
      canDelete: false,
      canApprovePayments: false,
      canManageWarehouses: false,
      canExportReports: false,
      canManageUsers: false,
      canManageBackupAndYearEnd: false,
    };
  }
  return {
    sections: ['dashboard', 'reports'],
    canCreate: false,
    canEdit: false,
    canDelete: false,
    canApprovePayments: false,
    canManageWarehouses: false,
    canExportReports: true,
    canManageUsers: false,
    canManageBackupAndYearEnd: false,
  };
}

export const UsersAndAuditView: React.FC = () => {
  const {
    hasUsers,
    currentUser,
    bootstrapAdmin,
    fetchUsers,
    createUser,
    updateUser,
    deleteUser,
    fetchAuditLogs,
  } = useAuth();
  const { settings } = useAccounting();

  const [activeTab, setActiveTab] = useState<'users' | 'audit'>('users');
  const [users, setUsers] = useState<AppUserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<UserAuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // First-run Admin bootstrap form state
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminFullName, setAdminFullName] = useState('مدیر کل');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState('');
  const [showAdminPwd, setShowAdminPwd] = useState(false);

  // User editor modal state
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUserProfile | null>(null);
  const [formUsername, setFormUsername] = useState('');
  const [formFullName, setFormFullName] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<AppUserRole>('accountant');
  const [formIsActive, setFormIsActive] = useState(true);
  const [formPerms, setFormPerms] = useState<AppUserPermissions>(() => getPresetPermissions('accountant'));
  const [formTelegramChatId, setFormTelegramChatId] = useState('');
  const [formBaleChatId, setFormBaleChatId] = useState('');
  const [showFormPwd, setShowFormPwd] = useState(false);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);

  // Audit filters
  const [auditUserFilter, setAuditUserFilter] = useState('all');
  const [auditActionFilter, setAuditActionFilter] = useState('all');
  const [auditModuleFilter, setAuditModuleFilter] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');

  const showMsg = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const loadUsers = async () => {
    if (!hasUsers) return;
    setLoading(true);
    const res = await fetchUsers();
    setLoading(false);
    if (res.ok) {
      setUsers(res.users);
    } else if (res.error) {
      showMsg('error', res.error);
    }
  };

  const loadAudit = async () => {
    setLoading(true);
    const res = await fetchAuditLogs({
      userId: auditUserFilter,
      actionType: auditActionFilter,
      module: auditModuleFilter,
      search: auditSearch.trim() || undefined,
      limit: 300,
    });
    setLoading(false);
    if (res.ok) {
      setAuditLogs(res.logs);
    }
  };

  useEffect(() => {
    if (hasUsers) {
      void loadUsers();
    }
  }, [hasUsers]);

  useEffect(() => {
    if (activeTab === 'audit') {
      void loadAudit();
    }
  }, [activeTab, auditUserFilter, auditActionFilter, auditModuleFilter]);

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminPassword.length < 8) {
      showMsg('error', 'رمز عبور مدیر کل باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    if (adminPassword !== adminPasswordConfirm) {
      showMsg('error', 'رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }
    setLoading(true);
    const res = await bootstrapAdmin({
      username: adminUsername.trim(),
      fullName: adminFullName.trim() || 'مدیر کل',
      password: adminPassword,
    });
    setLoading(false);
    if (res.ok) {
      setAdminPassword('');
      setAdminPasswordConfirm('');
      showMsg('success', 'حساب مدیر کل با رمزنگاری امن ایجاد شد و سیستم چندکاربره فعال گردید.');
    } else {
      showMsg('error', res.error || 'خطا در ایجاد مدیر کل');
    }
  };

  const openCreateUser = () => {
    setEditingUser(null);
    setFormUsername('');
    setFormFullName('');
    setFormPassword('');
    setFormRole('accountant');
    setFormIsActive(true);
    setFormPerms(getPresetPermissions('accountant'));
    setFormTelegramChatId('');
    setFormBaleChatId('');
    setIsUserModalOpen(true);
  };

  const openEditUser = (u: AppUserProfile) => {
    setEditingUser(u);
    setFormUsername(u.username);
    setFormFullName(u.fullName);
    setFormPassword('');
    setFormRole(u.role);
    setFormIsActive(u.isActive);
    setFormPerms({ ...u.permissions, sections: [...u.permissions.sections] });
    setFormTelegramChatId(u.telegramChatId || '');
    setFormBaleChatId(u.baleChatId || '');
    setIsUserModalOpen(true);
  };

  const handleRoleChange = (nextRole: AppUserRole) => {
    setFormRole(nextRole);
    setFormPerms(getPresetPermissions(nextRole));
  };

  const toggleSection = (key: AppSectionKey) => {
    if (formRole === 'admin') return;
    setFormPerms((prev) => {
      const exists = prev.sections.includes(key);
      const nextSections = exists
        ? prev.sections.filter((s) => s !== key)
        : [...prev.sections, key];
      return { ...prev, sections: nextSections.length > 0 ? nextSections : ['dashboard'] };
    });
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formFullName.trim()) {
      showMsg('error', 'نام و نام خانوادگی کاربر را وارد کنید.');
      return;
    }
    if (!editingUser && (!formUsername.trim() || formPassword.length < 8)) {
      showMsg('error', 'نام کاربری (حداقل ۳ کاراکتر انگلیسی) و رمز عبور (حداقل ۸ کاراکتر) الزامی است.');
      return;
    }
    if (editingUser && formPassword.trim().length > 0 && formPassword.trim().length < 8) {
      showMsg('error', 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.');
      return;
    }

    setLoading(true);
    if (editingUser) {
      const res = await updateUser(editingUser.id, {
        fullName: formFullName.trim(),
        password: formPassword.trim() ? formPassword : undefined,
        role: formRole,
        permissions: formPerms,
        isActive: formIsActive,
        telegramChatId: formTelegramChatId.trim(),
        baleChatId: formBaleChatId.trim(),
      });
      setLoading(false);
      if (res.ok) {
        setIsUserModalOpen(false);
        showMsg('success', `اطلاعات و سطح دسترسی «${formFullName.trim()}» بروزرسانی شد.`);
        void loadUsers();
      } else {
        showMsg('error', res.error || 'خطا در ویرایش کاربر');
      }
    } else {
      const res = await createUser({
        username: formUsername.trim(),
        fullName: formFullName.trim(),
        password: formPassword,
        role: formRole,
        permissions: formPerms,
        isActive: formIsActive,
        telegramChatId: formTelegramChatId.trim() || undefined,
        baleChatId: formBaleChatId.trim() || undefined,
      });
      setLoading(false);
      if (res.ok) {
        setIsUserModalOpen(false);
        showMsg('success', `کاربر «${formFullName.trim()}» با رمز عبور رمزنگاری‌شده ثبت شد.`);
        void loadUsers();
      } else {
        showMsg('error', res.error || 'خطا در ایجاد کاربر');
      }
    }
  };

  const handleConfirmDeleteUser = async (id: string) => {
    setLoading(true);
    const res = await deleteUser(id);
    setLoading(false);
    setConfirmDeleteUserId(null);
    if (res.ok) {
      showMsg('success', 'کاربر با موفقیت حذف شد.');
      void loadUsers();
    } else {
      showMsg('error', res.error || 'خطا در حذف کاربر');
    }
  };

  const sectionLabelMap = useMemo(() => {
    const map: Record<string, string> = {};
    SECTION_LABELS.forEach((s) => {
      map[s.key] = s.label;
    });
    return map;
  }, []);

  const handleExportAuditExcel = () => {
    exportStructuredExcel(
      `گزارش_عملکرد_کاربران_${getCurrentShamsiDate().replace(/\//g, '-')}`,
      [
        {
          sheetName: 'عملکرد کاربران',
          reportTitle: 'گزارش جامع عملکرد کاربران سامانه',
          companyName: settings.companyName || 'حسابداری مِه',
          subtitle: `تاریخ استخراج: ${getCurrentShamsiDate()}`,
          columns: [
            { header: 'تاریخ', key: 'shamsiDate', width: 13 },
            { header: 'ساعت', key: 'shamsiTime', width: 11 },
            { header: 'کاربر', key: 'fullName', width: 20 },
            { header: 'نام کاربری', key: 'username', width: 14 },
            { header: 'عملیات', key: 'actionLabel', width: 14 },
            { header: 'بخش', key: 'moduleLabel', width: 18 },
            { header: 'موضوع', key: 'entityLabel', width: 24 },
            { header: 'شرح جزئیات', key: 'details', width: 42 },
          ],
          rows: auditLogs.map((l) => ({
            shamsiDate: l.shamsiDate,
            shamsiTime: l.shamsiTime,
            fullName: l.fullName,
            username: l.username,
            actionLabel: ACTION_LABELS[l.actionType] || l.actionType,
            moduleLabel: sectionLabelMap[l.module] || l.module,
            entityLabel: l.entityLabel,
            details: l.details || '',
          })),
        },
      ]
    );
  };

  const handleExportAuditPdf = () => {
    exportStructuredPdf({
      reportTitle: 'گزارش عملکرد و رویدادهای کاربران',
      companyName: settings.companyName || 'حسابداری مِه',
      subtitle: `تاریخ چاپ: ${getCurrentShamsiDate()} | تعداد ردیف: ${auditLogs.length}`,
      landscape: true,
      columns: [
        { header: 'تاریخ و ساعت', key: 'dateTime' },
        { header: 'کاربر', key: 'fullName' },
        { header: 'عملیات', key: 'actionLabel' },
        { header: 'بخش', key: 'moduleLabel' },
        { header: 'موضوع و شرح', key: 'summary' },
      ],
      rows: auditLogs.map((l) => ({
        dateTime: `${l.shamsiDate} ${l.shamsiTime}`,
        fullName: `${l.fullName} (${l.username})`,
        actionLabel: ACTION_LABELS[l.actionType] || l.actionType,
        moduleLabel: sectionLabelMap[l.module] || l.module,
        summary: `${l.entityLabel}${l.details ? ` — ${l.details}` : ''}`,
      })),
    });
  };

  return (
    <div className="space-y-3 animate-in fade-in duration-150">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[#171717] tracking-tight">
            کاربران، سطح دسترسی و گزارش عملکرد
          </h2>
          <p className="text-[11px] text-[#5C5C57]">
            تعریف نام کاربری و رمز عبور رمزنگاری‌شده، تنظیم دسترسی ثبت/ویرایش/حذف و ردیابی کامل فعالیت هر کاربر
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-[#EFEFEA] rounded-xl gap-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
              activeTab === 'users'
                ? 'bg-white text-[#171717] shadow-2xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>کاربران و دسترسی‌ها ({users.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
              activeTab === 'audit'
                ? 'bg-white text-[#171717] shadow-2xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>گزارش عملکرد کاربران</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-[#ECF5F3] text-[#0F5C52] border-[#C6E2DC]'
              : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: USERS & RBAC */}
      {activeTab === 'users' && (
        <>
          {!hasUsers ? (
            <div className="bg-white border border-[#E5E5DF] rounded-2xl p-5 max-w-xl">
              <div className="flex items-start gap-3 pb-4 border-b border-[#EFEFEA]">
                <div className="w-10 h-10 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#171717]">
                    راه‌اندازی حساب مدیر کل و فعال‌سازی ورود با رمز عبور
                  </h3>
                  <p className="text-[11px] text-[#5C5C57] mt-1 leading-relaxed">
                    در حال حاضر هنوز کاربری تعریف نشده است. ابتدا حساب <strong>مدیر کل (دسترسی کامل)</strong> را با نام کاربری و رمز عبور دلخواه ایجاد کنید. پس از ثبت، رمزها به‌صورت رمزنگاری‌شده در PostgreSQL ذخیره شده و می‌توانید برای حسابدار، انباردار و فروشنده سطح دسترسی جداگانه تعریف کنید.
                  </p>
                </div>
              </div>

              <form onSubmit={handleBootstrapAdmin} className="pt-4 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#171717] mb-1">
                      نام و نام خانوادگی مدیر
                    </label>
                    <input
                      type="text"
                      value={adminFullName}
                      onChange={(e) => setAdminFullName(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl focus:border-[#0F5C52] focus:bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#171717] mb-1">
                      نام کاربری مدیر (انگلیسی)
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={adminUsername}
                      onChange={(e) => setAdminUsername(e.target.value)}
                      required
                      placeholder="admin"
                      className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl font-mono text-left focus:border-[#0F5C52] focus:bg-white outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#171717] mb-1">
                      رمز عبور (حداقل ۸ کاراکتر)
                    </label>
                    <div className="relative">
                      <input
                        type={showAdminPwd ? 'text' : 'password'}
                        dir="ltr"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        required
                        minLength={8}
                        className="w-full pl-9 pr-3 py-2 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl font-mono text-left focus:border-[#0F5C52] focus:bg-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPwd((v) => !v)}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8A8A82]"
                      >
                        {showAdminPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-[#171717] mb-1">
                      تکرار رمز عبور
                    </label>
                    <input
                      type={showAdminPwd ? 'text' : 'password'}
                      dir="ltr"
                      value={adminPasswordConfirm}
                      onChange={(e) => setAdminPasswordConfirm(e.target.value)}
                      required
                      minLength={8}
                      className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl font-mono text-left focus:border-[#0F5C52] focus:bg-white outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full sm:w-auto px-5 py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{loading ? 'در حال ثبت...' : 'ایجاد مدیر کل و فعال‌سازی امنیت'}</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="bg-white border border-[#E5E5DF] rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <ShieldCheck className="w-4 h-4 text-[#0F5C52]" />
                  <span className="font-bold text-[#171717]">لیست کاربران و سطوح دسترسی</span>
                  <span className="text-[11px] text-[#5C5C57]">
                    • رمزهای عبور با الگوریتم امن در سرور رمزنگاری می‌شوند
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadUsers()}
                    className="p-1.5 bg-white border border-[#E5E5DF] hover:bg-[#F7F7F5] rounded-lg text-[#5C5C57]"
                    title="بروزرسانی"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={openCreateUser}
                    className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>تعریف کاربر جدید</span>
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#EFEFEA]">
                {users.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  return (
                    <div
                      key={u.id}
                      className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[#FBFBF9] transition"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-xs text-[#171717]">{u.fullName}</span>
                          <span className="text-[11px] font-mono text-[#5C5C57] bg-[#F2F2EE] px-2 py-0.5 rounded-md">
                            @{u.username}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              u.role === 'admin' ? 'text-[#0F5C52]' : 'text-[#5C5C57]'
                            }`}
                          >
                            • {ROLE_LABELS[u.role]}
                          </span>
                          {!u.isActive && (
                            <span className="text-[10px] font-semibold text-[#B91C1C]">
                              • غیرفعال
                            </span>
                          )}
                          {isSelf && (
                            <span className="text-[10px] font-semibold text-[#0F5C52]">
                              (کاربر فعلی)
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5C5C57]">
                          <span>
                            ثبت:{' '}
                            <strong className={u.permissions.canCreate ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                              {u.permissions.canCreate ? 'مجاز' : 'محدود'}
                            </strong>
                          </span>
                          <span>
                            ویرایش:{' '}
                            <strong className={u.permissions.canEdit ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                              {u.permissions.canEdit ? 'مجاز' : 'محدود'}
                            </strong>
                          </span>
                          <span>
                            حذف:{' '}
                            <strong className={u.permissions.canDelete ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                              {u.permissions.canDelete ? 'مجاز' : 'محدود'}
                            </strong>
                          </span>
                          <span>
                            تایید پرداخت:{' '}
                            <strong className={u.permissions.canApprovePayments ? 'text-[#15803D]' : 'text-[#8A8A82]'}>
                              {u.permissions.canApprovePayments ? 'مجاز' : 'خیر'}
                            </strong>
                          </span>
                          <span>
                            منوها: <strong className="font-mono text-[#171717]">{u.permissions.sections.length}</strong> بخش
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end md:self-center">
                        <button
                          type="button"
                          onClick={() => openEditUser(u)}
                          className="px-2.5 py-1.5 bg-white hover:bg-[#F7F7F5] border border-[#E5E5DF] text-[#171717] rounded-lg text-[11px] font-semibold flex items-center gap-1 transition"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#0F5C52]" />
                          <span>ویرایش و دسترسی</span>
                        </button>

                        {!isSelf &&
                          (confirmDeleteUserId === u.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleConfirmDeleteUser(u.id)}
                                className="px-2.5 py-1.5 bg-[#B91C1C] text-white rounded-lg text-[11px] font-semibold"
                              >
                                تایید حذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(null)}
                                className="px-2 py-1.5 bg-white border border-[#E5E5DF] text-[#5C5C57] rounded-lg text-[11px]"
                              >
                                انصراف
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUserId(u.id)}
                              className="p-1.5 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] border border-[#E5E5DF] rounded-lg transition"
                              title="حذف کاربر"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB 2: AUDIT LOG */}
      {activeTab === 'audit' && (
        <div className="bg-white border border-[#E5E5DF] rounded-2xl p-3.5 space-y-3">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 min-w-[160px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void loadAudit();
                  }}
                  placeholder="جستجو در شرح عملیات یا کاربر..."
                  className="w-full pr-8 pl-2.5 py-1.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl text-xs outline-none focus:border-[#0F5C52]"
                />
              </div>

              <select
                value={auditUserFilter}
                onChange={(e) => setAuditUserFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl text-xs outline-none"
              >
                <option value="all">همه کاربران</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.username})
                  </option>
                ))}
              </select>

              <select
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl text-xs outline-none"
              >
                <option value="all">همه عملیات‌ها</option>
                {Object.entries(ACTION_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <select
                value={auditModuleFilter}
                onChange={(e) => setAuditModuleFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl text-xs outline-none"
              >
                <option value="all">همه بخش‌ها</option>
                {SECTION_LABELS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadAudit()}
                className="px-2.5 py-1.5 bg-white hover:bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl text-xs font-semibold flex items-center gap-1"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>بروزرسانی</span>
              </button>
              <button
                type="button"
                onClick={handleExportAuditExcel}
                className="px-2.5 py-1.5 bg-white hover:bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl text-xs font-semibold flex items-center gap-1 text-[#0F5C52]"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>اکسل</span>
              </button>
              <button
                type="button"
                onClick={handleExportAuditPdf}
                className="px-2.5 py-1.5 bg-white hover:bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl text-xs font-semibold flex items-center gap-1"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </div>
          </div>

          <PinchZoomReportWrapper contentMinWidth={760}>
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-[#FBFBF9] border-b border-[#E5E5DF] text-[11px] text-[#5C5C57]">
                  <th className="py-2.5 px-3 font-semibold">تاریخ و ساعت</th>
                  <th className="py-2.5 px-3 font-semibold">کاربر</th>
                  <th className="py-2.5 px-3 font-semibold">نوع عملیات</th>
                  <th className="py-2.5 px-3 font-semibold">بخش</th>
                  <th className="py-2.5 px-3 font-semibold">موضوع</th>
                  <th className="py-2.5 px-3 font-semibold">جزئیات عملکرد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEA]">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#8A8A82]">
                      هنوز فعالیتی با این فیلتر ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#FBFBF9]">
                      <td className="py-2 px-3 font-mono tabular-nums text-[11px] text-[#5C5C57] whitespace-nowrap">
                        {log.shamsiDate} — {log.shamsiTime}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <div className="font-semibold text-[#171717]">{log.fullName}</div>
                        <div className="text-[10px] font-mono text-[#8A8A82]">@{log.username}</div>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold text-[11px] ${
                            log.actionType === 'delete'
                              ? 'text-[#B91C1C]'
                              : log.actionType === 'create' || log.actionType === 'approve'
                              ? 'text-[#0F5C52]'
                              : 'text-[#5C5C57]'
                          }`}
                        >
                          {ACTION_LABELS[log.actionType] || log.actionType}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[#5C5C57] whitespace-nowrap">
                        {sectionLabelMap[log.module] || log.module}
                      </td>
                      <td className="py-2 px-3 font-semibold text-[#171717]">
                        {log.entityLabel}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[#5C5C57] max-w-md">
                        {log.details}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </PinchZoomReportWrapper>
        </div>
      )}

      {/* CREATE / EDIT USER MODAL */}
      {isUserModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-xl w-full max-w-2xl max-h-[94dvh] flex flex-col border border-[#E5E5DF] overflow-hidden pb-safe">
            <div className="px-5 py-3.5 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#0F5C52]" />
                <h3 className="text-sm font-bold text-[#171717]">
                  {editingUser ? `ویرایش کاربر: ${editingUser.fullName}` : 'تعریف کاربر و سطح دسترسی جدید'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsUserModalOpen(false)}
                className="p-1.5 text-[#8A8A82] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#171717] mb-1">نام و نام خانوادگی</label>
                  <input
                    type="text"
                    value={formFullName}
                    onChange={(e) => setFormFullName(e.target.value)}
                    required
                    placeholder="مثلاً: رضا محمدی"
                    className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl outline-none focus:border-[#0F5C52]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#171717] mb-1">نام کاربری (انگلیسی)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    disabled={Boolean(editingUser)}
                    required
                    placeholder="reza_acc"
                    className="w-full px-3 py-2 bg-[#FBFBF9] disabled:opacity-60 border border-[#E5E5DF] rounded-xl font-mono text-left outline-none focus:border-[#0F5C52]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#171717] mb-1">
                    {editingUser ? 'رمز عبور جدید (در صورت نیاز به تغییر)' : 'رمز عبور (رمزنگاری‌شده)'}
                  </label>
                  <div className="relative">
                    <input
                      type={showFormPwd ? 'text' : 'password'}
                      dir="ltr"
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      required={!editingUser}
                      minLength={editingUser ? 0 : 8}
                      placeholder={editingUser ? 'خالی = بدون تغییر' : 'حداقل ۸ کاراکتر'}
                      className="w-full pl-9 pr-3 py-2 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl font-mono text-left outline-none focus:border-[#0F5C52]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFormPwd((v) => !v)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8A8A82]"
                    >
                      {showFormPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#171717] mb-1">نقش پایه (الگوی دسترسی)</label>
                  <select
                    value={formRole}
                    onChange={(e) => handleRoleChange(e.target.value as AppUserRole)}
                    className="w-full px-3 py-2 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl outline-none focus:border-[#0F5C52]"
                  >
                    {Object.entries(ROLE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Action Permissions */}
              <div className="p-3.5 bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl space-y-2.5">
                <div className="font-bold text-[#171717] flex items-center justify-between">
                  <span>مجوزهای عملیاتی (ثبت، ویرایش، حذف و حساس)</span>
                  {formRole === 'admin' && (
                    <span className="text-[10px] text-[#0F5C52]">مدیر کل همیشه دسترسی کامل دارد</span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      ['canCreate', 'ثبت سند/فاکتور جدید'],
                      ['canEdit', 'ویرایش اطلاعات'],
                      ['canDelete', 'حذف اسناد و ردیف‌ها'],
                      ['canApprovePayments', 'تایید نهایی پرداخت‌ها'],
                      ['canManageWarehouses', 'مدیریت انبار و بارکد'],
                      ['canExportReports', 'خروجی اکسل/PDF/ربات'],
                      ['canManageBackupAndYearEnd', 'بکاپ SQL و سال مالی'],
                      ['canManageUsers', 'مدیریت کاربران'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className={`flex items-center gap-2 p-2 rounded-lg border bg-white cursor-pointer ${
                        formRole === 'admin' ? 'opacity-70 cursor-not-allowed' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={formRole === 'admin'}
                        checked={formRole === 'admin' ? true : Boolean(formPerms[key])}
                        onChange={(e) =>
                          setFormPerms((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="accent-[#0F5C52] w-3.5 h-3.5"
                      />
                      <span className="text-[11px] font-medium text-[#171717]">{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Section Access */}
              <div className="p-3.5 bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl space-y-2.5">
                <div className="font-bold text-[#171717]">بخش‌ها و منوهای مجاز برای این کاربر</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {SECTION_LABELS.map((sec) => {
                    const checked = formRole === 'admin' || formPerms.sections.includes(sec.key);
                    return (
                      <label
                        key={sec.key}
                        className={`flex items-center gap-2 p-2 rounded-lg border bg-white cursor-pointer ${
                          formRole === 'admin' ? 'opacity-70 cursor-not-allowed' : ''
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={formRole === 'admin'}
                          checked={checked}
                          onChange={() => toggleSection(sec.key)}
                          className="accent-[#0F5C52] w-3.5 h-3.5"
                        />
                        <span className="text-[11px] text-[#171717]">{sec.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Bot Chat ID Binding for RBAC Bot Menu */}
              <div className="p-3.5 bg-[#F4F9F8] border border-[#C6E2DC] rounded-xl space-y-2.5">
                <div className="font-bold text-[#0B463E] text-xs">اتصال ربات تلگرام و بله (نمایش منوی دقیق بر اساس دسترسی کاربر)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#171717] mb-1 text-[11px]">شناسه عددی تلگرام کاربر</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={formTelegramChatId}
                      onChange={(e) => setFormTelegramChatId(e.target.value)}
                      placeholder="مثال: 123456789"
                      className="w-full px-3 py-2 bg-white border border-[#C6E2DC] rounded-lg font-mono text-left text-xs outline-none focus:border-[#0F5C52]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#171717] mb-1 text-[11px]">شناسه عددی بله کاربر</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={formBaleChatId}
                      onChange={(e) => setFormBaleChatId(e.target.value)}
                      placeholder="مثال: 987654321"
                      className="w-full px-3 py-2 bg-white border border-[#C6E2DC] rounded-lg font-mono text-left text-xs outline-none focus:border-[#0F5C52]"
                    />
                  </div>
                </div>
                <div className="text-[10.5px] text-[#0F5C52]">
                  پس از ثبت شناسه، منوی ربات برای این کاربر دقیقاً مطابق نقش و مجوزهای بالا تنظیم می‌شود.
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formIsActive}
                  onChange={(e) => setFormIsActive(e.target.checked)}
                  className="accent-[#0F5C52] w-4 h-4"
                />
                <span className="font-semibold text-[#171717]">حساب کاربری فعال باشد</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EFEFEA]">
                <button
                  type="button"
                  onClick={() => setIsUserModalOpen(false)}
                  className="px-4 py-2 bg-white border border-[#E5E5DF] hover:bg-[#F7F7F5] rounded-xl font-semibold text-[#5C5C57]"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold transition"
                >
                  {loading ? 'در حال ذخیره...' : editingUser ? 'ذخیره تغییرات کاربر' : 'ثبت کاربر جدید'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
