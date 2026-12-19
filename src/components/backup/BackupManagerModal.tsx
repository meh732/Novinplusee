import React, { useState, useRef } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { BackupSnapshot } from '../../types/accounting';
import {
  ShieldCheck,
  Download,
  Upload,
  Clock,
  History,
  RotateCcw,
  Trash2,
  X,
  FileCheck2,
  AlertCircle,
  Database,
  PlusCircle,
  HardDriveDownload,
  CheckCircle2,
  Layers,
  FileSpreadsheet,
  Users,
  Building,
  Package,
  Cloud,
  LogIn,
  LogOut,
  Loader2,
  Bot
} from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  auth,
  signInWithGoogleForBackup,
  signOutCloudBackup,
  saveCloudBackupSnapshot,
  listCloudBackupSnapshots,
} from '../../lib/firebase';
import { getCurrentShamsiDate } from '../../utils/dateUtils';
import { parsePostgresSqlDumpToState } from '../../utils/postgresSqlBackup';

interface BackupManagerModalProps {
  onClose: () => void;
}

export const BackupManagerModal: React.FC<BackupManagerModalProps> = ({ onClose }) => {
  const {
    autoBackupSnapshots,
    createBackupSnapshot,
    restoreSnapshot,
    deleteSnapshot,
    clearAllSnapshots,
    exportSnapshotSQL,
    exportDatabaseSQL,
    importDatabaseSQL,
    importDatabaseJSON,
    lastBackupTime,
    invoices,
    vouchers,
    contacts,
    products,
    chartOfAccounts,
    bankAccounts,
    productCategories,
    expenses,
    financialYears,
    cheques,
    financialTransactions,
    warehouses,
    fabricLabels,
    dispatchOrders,
    paymentApprovals,
    settings,
    dbEngineInfo,
    botBackupLogs
  } = useAccounting();

  const [activeTab, setActiveTab] = useState<'file' | 'snapshots' | 'cloud'>('file');
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'restore_snap' | 'delete_snap' | 'clear_all';
    snap?: BackupSnapshot;
  } | null>(null);
  const [pendingFilePayload, setPendingFilePayload] = useState<{
    raw: string;
    parsed: any;
    shamsiDate?: string;
    fileName: string;
  } | null>(null);

  const [cloudUser, setCloudUser] = useState<User | null>(() => auth.currentUser);
  const [cloudSnapshots, setCloudSnapshots] = useState<any[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setCloudUser(u);
      if (u && activeTab === 'cloud') {
        setCloudLoading(true);
        listCloudBackupSnapshots(10)
          .then((items) => setCloudSnapshots(items))
          .catch(() => {})
          .finally(() => setCloudLoading(false));
      } else if (!u) {
        setCloudSnapshots([]);
      }
    });
    return () => unsub();
  }, [activeTab]);

  const handleLoadCloudSnapshots = async () => {
    if (!cloudUser) return;
    setCloudLoading(true);
    try {
      const items = await listCloudBackupSnapshots(10);
      setCloudSnapshots(items);
    } catch (err: any) {
      showError('خطا در دریافت لیست بکاپ‌های ابری (اتصال اینترنت را بررسی کنید).');
    } finally {
      setCloudLoading(false);
    }
  };

  const handleCloudSignIn = async () => {
    setCloudLoading(true);
    try {
      const cred = await signInWithGoogleForBackup();
      setCloudUser(cred.user);
      const items = await listCloudBackupSnapshots(10);
      setCloudSnapshots(items);
      showSuccess('اتصال حساب گوگل برای پشتیبان ابری انجام شد.');
    } catch (err: any) {
      showError('خطا در ورود به حساب گوگل (مطمئن شوید اینترنت متصل است).');
    } finally {
      setCloudLoading(false);
    }
  };

  const handleSaveToCloud = async () => {
    if (!cloudUser) return;
    setCloudLoading(true);
    try {
      await saveCloudBackupSnapshot({
        companyName: settings.companyName || 'حسابداری مِه',
        financialYear: settings.financialYear || '1404',
        dbEngine: dbEngineInfo.dbEngine || 'postgresql-embedded',
        dbVersion: dbEngineInfo.version || 1,
        shamsiDate: getCurrentShamsiDate(),
        counts: {
          invoices: invoices.length,
          vouchers: vouchers.length,
          contacts: contacts.length,
          products: products.length,
          accounts: chartOfAccounts.length,
        },
        data: {
          settings,
          chartOfAccounts,
          contacts,
          bankAccounts,
          productCategories,
          products,
          invoices,
          vouchers,
          expenses,
          financialYears,
          cheques,
          financialTransactions,
          warehouses,
          fabricLabels,
          dispatchOrders,
          paymentApprovals,
        },
      });
      await handleLoadCloudSnapshots();
      showSuccess('نسخه پشتیبان کامل با موفقیت در فضای ابری ذخیره شد.');
    } catch (err: any) {
      showError('ذخیره‌سازی در فضای ابری با خطا مواجه شد.');
    } finally {
      setCloudLoading(false);
    }
  };

  const showSuccess = (msg: string) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(null), 3500);
  };

  const showError = (msg: string) => {
    setErrorMessage(msg);
    setTimeout(() => setErrorMessage(null), 4000);
  };

  const handleManualSnapshot = () => {
    const snap = createBackupSnapshot('پشتیبان دستی توسط کاربر');
    showSuccess(`نسخه پشتیبان دستی (${snap.shamsiTime}) با موفقیت ایجاد و ذخیره شد.`);
  };

  const handleRestoreSnapshot = (snap: BackupSnapshot) => {
    setConfirmAction({ type: 'restore_snap', snap });
  };

  const executeConfirmedAction = () => {
    if (!confirmAction) return;
    if (confirmAction.type === 'restore_snap' && confirmAction.snap) {
      const ok = restoreSnapshot(confirmAction.snap.id);
      if (ok) {
        showSuccess('کلیه اطلاعات و اسناد با موفقیت به نسخه انتخاب‌شده بازگردانی شد.');
      } else {
        showError('خطا در بازگردانی نسخه پشتیبان.');
      }
    } else if (confirmAction.type === 'delete_snap' && confirmAction.snap) {
      deleteSnapshot(confirmAction.snap.id);
      showSuccess('نسخه پشتیبان انتخاب‌شده حذف شد.');
    } else if (confirmAction.type === 'clear_all') {
      clearAllSnapshots();
      showSuccess('آرشیو با موفقیت پاکسازی شد.');
    }
    setConfirmAction(null);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.sql')) {
      showError('فقط فایل پشتیبان PostgreSQL با پسوند .sql پشتیبانی می‌شود.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const content = evt.target?.result as string;
        const parsedRes = parsePostgresSqlDumpToState(content);

        if (!parsedRes.valid || !parsedRes.data) {
          showError(parsedRes.error || 'فایل SQL انتخاب شده ساختار معتبر پایگاه‌داده PostgreSQL حسابداری را ندارد.');
          setPendingFilePayload(null);
          return;
        }

        setPendingFilePayload({
          raw: content,
          parsed: parsedRes.data,
          shamsiDate: parsedRes.shamsiDate,
          fileName: file.name,
        });
      } catch {
        showError('فایل SQL انتخاب شده نامعتبر بوده یا خوانده نشد.');
        setPendingFilePayload(null);
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConfirmFileRestore = async () => {
    if (!pendingFilePayload) return;
    const res = await importDatabaseSQL(pendingFilePayload.raw);
    if (res.ok) {
      showSuccess(`اطلاعات PostgreSQL فایل «${pendingFilePayload.fileName}» با موفقیت بازیابی شد.`);
      setPendingFilePayload(null);
    } else {
      showError(res.error || 'خطا در اعمال فایل پشتیبان SQL.');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-y-auto">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-xl w-full max-w-4xl max-h-[92dvh] flex flex-col border border-[#E5E5DF] animate-in fade-in zoom-in-95 duration-150 text-[#171717] pb-safe overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#EFEFEA] flex items-center justify-between bg-[#FBFBF9]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-[#171717] flex items-center gap-2 flex-wrap">
                <span>پشتیبان‌گیری خودکار و بازگردانی اطلاعات</span>
                <span className="text-[11px] font-semibold text-[#0F5C52]">
                  • ذخیره خودکار فعال
                </span>
              </h3>
              <p className="text-[11px] text-[#5C5C57] mt-0.5">
                ثبت خودکار هنگام خروج از مرورگر و بازیابی نسخه‌های پیشین
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#8A8A82] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Alerts */}
        {successMessage && (
          <div className="mx-5 mt-3 p-2.5 bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] rounded-xl text-xs flex items-center gap-2 font-semibold animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="mx-5 mt-3 p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl text-xs flex items-center gap-2 font-semibold animate-in fade-in">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Tabs & Top Actions */}
        <div className="px-5 py-3 border-b border-[#EFEFEA] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FBFBF9]/60">
          <div className="inline-flex items-center p-1 bg-[#EFEFEA] rounded-xl gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => setActiveTab('file')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                activeTab === 'file'
                  ? 'bg-white text-[#171717] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>پشتیبان PostgreSQL (.sql)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('snapshots')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                activeTab === 'snapshots'
                  ? 'bg-white text-[#171717] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>آرشیو خودکار ({autoBackupSnapshots.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('cloud')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                activeTab === 'cloud'
                  ? 'bg-white text-[#171717] shadow-2xs'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>پشتیبان ابری</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleManualSnapshot}
              id="btn-create-manual-snapshot"
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold transition"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>ذخیره در آرشیو</span>
            </button>
            <button
              type="button"
              onClick={() => void exportDatabaseSQL()}
              id="btn-quick-download-sql"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#F7F7F5] border border-[#E5E5DF] text-[#171717] rounded-xl text-xs font-semibold transition"
            >
              <Download className="w-3.5 h-3.5 text-[#0F5C52]" />
              <span>دانلود SQL</span>
            </button>
          </div>
        </div>

        {confirmAction && (
          <div className="mx-5 mt-3 p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#92400E]">
              {confirmAction.type === 'restore_snap' && confirmAction.snap
                ? `آیا از بازیابی نسخه مورخ «${confirmAction.snap.shamsiDate} ساعت ${confirmAction.snap.shamsiTime}» اطمینان دارید؟`
                : confirmAction.type === 'delete_snap'
                ? 'آیا از حذف این نسخه پشتیبان از آرشیو اطمینان دارید؟'
                : 'آیا از پاکسازی تمام تاریخچه آرشیو پشتیبان‌ها اطمینان دارید؟'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={executeConfirmedAction}
                className="px-3 py-1 bg-[#0F5C52] text-white rounded-lg font-semibold text-[11px]"
              >
                بله، انجام شود
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3 py-1 bg-white border border-[#E5E5DF] text-[#5C5C57] rounded-lg font-semibold text-[11px]"
              >
                انصراف
              </button>
            </div>
          </div>
        )}

        {/* Content Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* Unified Horizontal Summary Strip */}
          <div className="bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#EFEFEA]">
            <div className="px-3.5 py-2.5">
              <span className="text-[10px] text-[#8A8A82] flex items-center gap-1">
                <FileSpreadsheet className="w-3 h-3" /> فاکتورها
              </span>
              <span className="font-bold text-[#171717] font-mono tabular-nums mt-0.5 block">
                {invoices.length} عدد
              </span>
            </div>
            <div className="px-3.5 py-2.5">
              <span className="text-[10px] text-[#8A8A82] flex items-center gap-1">
                <Layers className="w-3 h-3" /> اسناد دوبل
              </span>
              <span className="font-bold text-[#171717] font-mono tabular-nums mt-0.5 block">
                {vouchers.length} سند
              </span>
            </div>
            <div className="px-3.5 py-2.5">
              <span className="text-[10px] text-[#8A8A82] flex items-center gap-1">
                <Users className="w-3 h-3" /> طرف‌حساب‌ها
              </span>
              <span className="font-bold text-[#171717] font-mono tabular-nums mt-0.5 block">
                {contacts.length} شخص
              </span>
            </div>
            <div className="px-3.5 py-2.5">
              <span className="text-[10px] text-[#8A8A82] flex items-center gap-1">
                <Package className="w-3 h-3" /> کالا و انبار
              </span>
              <span className="font-bold text-[#171717] font-mono tabular-nums mt-0.5 block">
                {products.length} کالا
              </span>
            </div>
            <div className="px-3.5 py-2.5 col-span-2 sm:col-span-1">
              <span className="text-[10px] text-[#8A8A82] flex items-center gap-1">
                <Building className="w-3 h-3" /> سرفصل‌ها
              </span>
              <span className="font-bold text-[#171717] font-mono tabular-nums mt-0.5 block">
                {chartOfAccounts.length} حساب
              </span>
            </div>
          </div>

          {/* TAB 1: Auto-Snapshots Archive */}
          {activeTab === 'snapshots' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-[#171717] flex items-center gap-1.5">
                    <History className="w-4 h-4 text-[#0F5C52]" />
                    <span>آرشیو نسخه‌های ذخیره شده هنگام خروج و رویدادها</span>
                  </h4>
                  <p className="text-[11px] text-[#5C5C57] mt-0.5">
                    سامانه هنگام خروج از مرورگر یا بستن تب، آخرین وضعیت را به صورت خودکار ذخیره می‌کند.
                  </p>
                </div>
                {autoBackupSnapshots.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmAction({ type: 'clear_all' })}
                    className="text-[#B91C1C] hover:bg-[#FEF2F2] text-[11px] font-semibold flex items-center gap-1 px-2 py-1 rounded-lg transition"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>پاکسازی آرشیو</span>
                  </button>
                )}
              </div>

              {autoBackupSnapshots.length === 0 ? (
                <div className="p-8 text-center bg-[#FBFBF9] border border-dashed border-[#D4D4CC] rounded-xl space-y-2">
                  <Database className="w-8 h-8 text-[#8A8A82] mx-auto" />
                  <p className="font-bold text-[#171717] text-xs">هنوز نسخه پشتیبانی در آرشیو ثبت نشده است</p>
                  <p className="text-[11px] text-[#5C5C57]">
                    با کلیک بر روی «ایجاد نسخه پشتیبان» یا هنگام بستن برنامه، به صورت خودکار ثبت خواهد شد.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
                  {autoBackupSnapshots.map((snap, idx) => (
                    <div
                      key={snap.id}
                      className="p-3 bg-white border border-[#E5E5DF] hover:border-[#0F5C52]/40 rounded-xl transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="w-5 h-5 rounded-full bg-[#F2F2EE] text-[#5C5C57] flex items-center justify-center font-mono font-semibold text-[10px]">
                            {idx + 1}
                          </span>
                          <span className="font-semibold text-[#171717] text-xs">{snap.reason}</span>
                          <span className="text-[10px] px-2 py-0.5 bg-[#F2F2EE] text-[#5C5C57] font-mono rounded-md">
                            {snap.shamsiDate} - {snap.shamsiTime}
                          </span>
                          <span className="text-[10px] text-[#8A8A82] font-mono">
                            ({(snap.sizeBytes / 1024).toFixed(1)} KB)
                          </span>
                        </div>
                        <div className="text-[11px] text-[#5C5C57] flex items-center gap-3 pr-7 font-mono">
                          <span>فاکتور: {snap.counts.invoices}</span>
                          <span>•</span>
                          <span>اسناد: {snap.counts.vouchers}</span>
                          <span>•</span>
                          <span>اشخاص: {snap.counts.contacts}</span>
                          <span>•</span>
                          <span>کالاها: {snap.counts.products}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => handleRestoreSnapshot(snap)}
                          title="بازیابی این نسخه"
                          className="px-2.5 py-1.5 bg-[#ECF5F3] text-[#0F5C52] hover:bg-[#DDF0EB] border border-[#C6E2DC] rounded-lg text-[11px] font-semibold flex items-center gap-1 transition"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>بازیابی</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => exportSnapshotSQL(snap)}
                          title="دانلود فایل PostgreSQL (.sql) این نسخه"
                          className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#F7F7F5] rounded-lg border border-[#E5E5DF] transition"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ type: 'delete_snap', snap })}
                          title="حذف از آرشیو"
                          className="p-1.5 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg border border-[#E5E5DF] transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: PostgreSQL SQL Export / Import ONLY */}
          {activeTab === 'file' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-3">
                  <div className="flex items-center gap-2 text-[#171717] font-bold">
                    <Download className="w-4 h-4 text-[#0F5C52]" />
                    <span>خروجی پشتیبان PostgreSQL (.sql)</span>
                  </div>
                  <p className="text-[#5C5C57] text-[11px] leading-relaxed">
                    یک فایل استاندارد SQL پستگرس شامل تمامی جداول حسابداری، سرفصل‌ها، اشخاص، بانک‌ها، انبار، طاقه‌ها، چک‌ها و اسناد دوبل تولید و دانلود می‌شود.
                  </p>
                  <button
                    type="button"
                    onClick={() => void exportDatabaseSQL()}
                    className="w-full py-2 px-3 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition"
                  >
                    <Download className="w-4 h-4" />
                    <span>دانلود فایل PostgreSQL (.sql)</span>
                  </button>
                </div>

                <div className="p-4 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-3">
                  <div className="flex items-center gap-2 text-[#171717] font-bold">
                    <Upload className="w-4 h-4 text-[#0F5C52]" />
                    <span>بازیابی پایگاه‌داده از فایل PostgreSQL (.sql)</span>
                  </div>
                  <p className="text-[#5C5C57] text-[11px] leading-relaxed">
                    فقط فایل پشتیبان استاندارد <strong className="font-mono">.sql</strong> را انتخاب کنید تا با اعتبارسنجی امن، کلیه جداول در دیتابیس PostgreSQL بازیابی شوند.
                  </p>
                  <label className="w-full py-2 px-3 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#E5E5DF] rounded-xl font-semibold flex items-center justify-center gap-2 cursor-pointer transition">
                    <Upload className="w-4 h-4 text-[#0F5C52]" />
                    <span>انتخاب فایل پشتیبان .sql</span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".sql"
                      onChange={handleFileSelect}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {pendingFilePayload && (
                <div className="p-4 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[#92400E] font-bold text-xs">
                      <FileCheck2 className="w-4 h-4 text-[#B45309]" />
                      <span>پیش‌نمایش فایل PostgreSQL: {pendingFilePayload.fileName}</span>
                    </div>
                    <span className="text-[10px] text-[#B45309] font-semibold">آماده بازگردانی</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white p-3 rounded-lg border border-[#FDE68A] text-[11px]">
                    <div>
                      نام شرکت: <strong>{pendingFilePayload.parsed.settings?.companyName || 'نامشخص'}</strong>
                    </div>
                    <div>
                      تاریخ بکاپ:{' '}
                      <strong className="font-mono">{pendingFilePayload.shamsiDate || '-'}</strong>
                    </div>
                    <div>
                      تعداد فاکتورها:{' '}
                      <strong className="font-mono text-[#0F5C52]">
                        {pendingFilePayload.parsed.invoices?.length || 0}
                      </strong>
                    </div>
                    <div>
                      تعداد اسناد:{' '}
                      <strong className="font-mono text-[#171717]">
                        {pendingFilePayload.parsed.vouchers?.length || 0}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setPendingFilePayload(null)}
                      className="px-3 py-1.5 bg-white text-[#5C5C57] border border-[#E5E5DF] hover:bg-[#F7F7F5] rounded-lg font-semibold text-xs"
                    >
                      انصراف
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmFileRestore}
                      className="px-4 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold text-xs flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>تایید و بازگردانی این فایل</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Optional Cloud Backup */}
          {activeTab === 'cloud' && (
            <div className="space-y-4">
              <div className="p-4 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl flex items-start justify-between gap-3 flex-wrap">
                <div className="space-y-1 flex-1 min-w-[240px]">
                  <div className="font-bold text-[#171717] flex items-center gap-1.5">
                    <Cloud className="w-4 h-4 text-[#0F5C52]" />
                    <span>پشتیبان‌گیری ابری اختیاری</span>
                  </div>
                  <p className="text-[11px] text-[#5C5C57] leading-relaxed">
                    کارکرد روزانه نرم‌افزار کاملاً محلی و آفلاین روی شبکه شماست. در صورت نیاز به نگهداری یک نسخه اضطراری خارج از شرکت، می‌توانید با اتصال به حساب گوگل بکاپ خود را ذخیره کنید.
                  </p>
                </div>
                <div className="shrink-0 flex items-center gap-2">
                  {cloudUser ? (
                    <button
                      type="button"
                      onClick={() => signOutCloudBackup()}
                      className="px-3 py-1.5 bg-white border border-[#E5E5DF] text-[#5C5C57] hover:bg-[#F7F7F5] rounded-lg font-semibold text-[11px] flex items-center gap-1"
                    >
                      <LogOut className="w-3.5 h-3.5 text-[#B91C1C]" />
                      <span>خروج ({cloudUser.email || cloudUser.displayName})</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCloudSignIn}
                      disabled={cloudLoading}
                      className="px-3.5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold text-xs flex items-center gap-1.5 transition"
                    >
                      {cloudLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                      <span>ورود با حساب گوگل</span>
                    </button>
                  )}
                </div>
              </div>

              {cloudUser && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleSaveToCloud}
                      disabled={cloudLoading}
                      className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-60 text-white rounded-xl font-semibold text-xs flex items-center gap-1.5"
                    >
                      {cloudLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
                      <span>ارسال نسخه جدید به فضای ابری</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadCloudSnapshots}
                      className="px-3 py-1.5 bg-white hover:bg-[#F7F7F5] border border-[#E5E5DF] text-[#5C5C57] rounded-lg font-semibold text-[11px]"
                    >
                      بروزرسانی لیست
                    </button>
                  </div>

                  {cloudSnapshots.length === 0 ? (
                    <div className="p-6 text-center bg-[#FBFBF9] border border-dashed border-[#D4D4CC] rounded-xl text-[#8A8A82]">
                      هنوز بکاپ ابری برای این حساب ذخیره نشده است.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {cloudSnapshots.map((cs) => (
                        <div
                          key={cs.id}
                          className="p-3 bg-white border border-[#E5E5DF] rounded-xl flex items-center justify-between gap-2"
                        >
                          <div className="space-y-0.5">
                            <div className="font-semibold text-[#171717]">
                              {cs.companyName} • تاریخ {cs.shamsiDate}
                            </div>
                            <div className="text-[11px] text-[#5C5C57] font-mono">
                              نسخه v{cs.dbVersion} • فاکتور: {cs.counts?.invoices || 0} • اسناد: {cs.counts?.vouchers || 0}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (cs.data && importDatabaseJSON(JSON.stringify(cs.data))) {
                                showSuccess('نسخه پشتیبان ابری با موفقیت بازیابی شد.');
                              } else {
                                showError('خطا در بازیابی نسخه ابری.');
                              }
                            }}
                            className="px-3 py-1.5 bg-[#ECF5F3] text-[#0F5C52] hover:bg-[#DDF0EB] border border-[#C6E2DC] rounded-lg font-semibold text-[11px] flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>بازیابی</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="p-3 bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-2 font-semibold text-[#5C5C57]">
                  <Bot className="w-4 h-4 text-[#0F5C52]" />
                  <span>سوابق ارسال خودکار ربات (تلگرام و بله):</span>
                </div>
                <span className="font-mono font-bold text-[#171717]">{botBackupLogs.length} گزارش ثبت‌شده</span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between text-xs text-[#5C5C57]">
          <div className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-[#8A8A82]" />
            <span>آخرین پشتیبان‌گیری موفق: </span>
            <span className="font-mono font-semibold text-[#171717]">{lastBackupTime || 'لحظاتی پیش'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#E5E5DF] rounded-xl font-semibold transition"
          >
            بستن پنجره
          </button>
        </div>
      </div>
    </div>
  );
};
