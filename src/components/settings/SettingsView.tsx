import React, { useState, useEffect } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import {
  Settings,
  Building2,
  Coins,
  FileCheck2,
  Download,
  Upload,
  RefreshCw,
  Save,
  CheckCircle2,
  ShieldCheck,
  History,
  HardDrive,
  Calendar,
  Lock,
  Plus,
  Percent,
  ToggleLeft,
  ToggleRight,
  Check,
  Layers,
  Send,
  Bot,
  MessageSquare,
  Clock,
  Radio,
  Loader2,
  AlertCircle,
  Database,
  Server,
  FolderOpen,
  Network
} from 'lucide-react';
import { BackupManagerModal } from '../backup/BackupManagerModal';
import { YearEndClosingModal } from '../yearEnd/YearEndClosingModal';
import { ApiProxySecuritySection } from './ApiProxySecuritySection';
import { useAuth } from '../../context/AuthContext';
import type { ElectronServerStatus } from '../../vite-env';

export const SettingsView: React.FC = () => {
  const { currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'admin';
  const {
    settings,
    updateSettings,
    exportDatabaseSQL,
    importDatabaseSQL,
    resetToDefaultData,
    autoBackupSnapshots,
    financialYears,
    createNewFinancialYear,
    switchFinancialYear,
    triggerBotBackupNow,
    dbEngineInfo,
    botBackupLogs,
    syncMutations,
    refreshServerDiagnostics,
  } = useAccounting();

  const [companyName, setCompanyName] = useState(settings.companyName || 'حسابداری مِه');
  const [tagline, setTagline] = useState(settings.tagline || 'سامانه یکپارچه و استاندارد مالی و بازرگانی');
  const [financialYear, setFinancialYear] = useState(settings.financialYear || '1403');
  const [currency, setCurrency] = useState(settings.currency);
  const [enableTax, setEnableTax] = useState(settings.enableTax !== false);
  const [autoGenerateVouchers, setAutoGenerateVouchers] = useState(settings.autoGenerateVouchers);
  const [taxRate, setTaxRate] = useState(settings.taxRate || settings.defaultTaxRate || 10);
  const [nationalCode, setNationalCode] = useState(settings.nationalCode || '');
  const [economicCode, setEconomicCode] = useState(settings.economicCode || '');
  const [phone, setPhone] = useState(settings.phone || '');
  const [postalCode, setPostalCode] = useState(settings.postalCode || '');
  const [address, setAddress] = useState(settings.address || '');
  const [invoiceFooterNote, setInvoiceFooterNote] = useState(
    settings.invoiceFooterNote || 'کلیه اجناس فروخته شده طبق شرایط گارانتی معتبر شرکت می‌باشد. از اعتماد شما سپاسگزاریم.'
  );

  // Warehouse Receipt, Scale & Purchase Workflow Rules
  const [requireReceiptBeforePurchase, setRequireReceiptBeforePurchase] = useState(
    settings.warehouseWorkflow?.requireReceiptBeforePurchase ?? true
  );
  const [exemptYarnFromReceipt, setExemptYarnFromReceipt] = useState(
    settings.warehouseWorkflow?.exemptYarnFromReceipt ?? true
  );
  const [autoPrintLabelOnScale, setAutoPrintLabelOnScale] = useState(
    settings.warehouseWorkflow?.autoPrintLabelOnScale ?? true
  );

  // Bot Backup & Warehouse/Customer Dispatch State
  const [botEnabled, setBotEnabled] = useState(settings.botBackup?.enabled || false);
  const [botIntervalHours, setBotIntervalHours] = useState(settings.botBackup?.intervalHours || 6);
  const [telegramEnabled, setTelegramEnabled] = useState(settings.botBackup?.telegramEnabled || false);
  const [telegramBotToken, setTelegramBotToken] = useState(settings.botBackup?.telegramBotToken || '');
  const [telegramAdminChatIds, setTelegramAdminChatIds] = useState(settings.botBackup?.telegramAdminChatIds || '');
  const [telegramWarehouseChatIds, setTelegramWarehouseChatIds] = useState(settings.botBackup?.telegramWarehouseChatIds || '');
  const [baleEnabled, setBaleEnabled] = useState(settings.botBackup?.baleEnabled || false);
  const [baleBotToken, setBaleBotToken] = useState(settings.botBackup?.baleBotToken || '');
  const [baleAdminChatIds, setBaleAdminChatIds] = useState(settings.botBackup?.baleAdminChatIds || '');
  const [baleWarehouseChatIds, setBaleWarehouseChatIds] = useState(settings.botBackup?.baleWarehouseChatIds || '');
  const [autoSendBijakToWarehouseBot, setAutoSendBijakToWarehouseBot] = useState(
    settings.botBackup?.autoSendBijakToWarehouseBot ?? true
  );
  const [autoSendInvoiceToCustomerBot, setAutoSendInvoiceToCustomerBot] = useState(
    settings.botBackup?.autoSendInvoiceToCustomerBot ?? true
  );
  const [isSendingBotTest, setIsSendingBotTest] = useState(false);
  const [botTestResults, setBotTestResults] = useState<Array<{ platform: string; targetChatId: string; success: boolean; message?: string }> | null>(null);

  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isYearEndModalOpen, setIsYearEndModalOpen] = useState(false);
  const [newYearInput, setNewYearInput] = useState('');
  const [showAddYear, setShowAddYear] = useState(false);
  const [electronStatus, setElectronStatus] = useState<ElectronServerStatus | null>(null);
  const [remoteUrlInput, setRemoteUrlInput] = useState('');
  const [electronPortInput, setElectronPortInput] = useState('3000');
  const [electronFeedback, setElectronFeedback] = useState<string | null>(null);

  useEffect(() => {
    refreshServerDiagnostics();
    if (window.electronAPI?.isElectron) {
      window.electronAPI.getServerStatus().then((st) => {
        setElectronStatus(st);
        setElectronPortInput(String(st.port || 3000));
        if (st.remoteUrl) setRemoteUrlInput(st.remoteUrl);
      }).catch(() => {});
    }
  }, []);

  // Sync local form state when central server settings are loaded or updated
  useEffect(() => {
    setCompanyName(settings.companyName || 'حسابداری مِه');
    setTagline(settings.tagline || 'سامانه یکپارچه و استاندارد مالی و بازرگانی');
    setFinancialYear(settings.financialYear || '1403');
    setCurrency(settings.currency);
    setEnableTax(settings.enableTax !== false);
    setAutoGenerateVouchers(settings.autoGenerateVouchers);
    setTaxRate(settings.taxRate ?? settings.defaultTaxRate ?? 10);
    setNationalCode(settings.nationalCode || '');
    setEconomicCode(settings.economicCode || '');
    setPhone(settings.phone || '');
    setPostalCode(settings.postalCode || '');
    setAddress(settings.address || '');
    setInvoiceFooterNote(
      settings.invoiceFooterNote || 'کلیه اجناس فروخته شده طبق شرایط گارانتی معتبر شرکت می‌باشد. از اعتماد شما سپاسگزاریم.'
    );
    setBotEnabled(settings.botBackup?.enabled || false);
    setBotIntervalHours(settings.botBackup?.intervalHours || 6);
    setTelegramEnabled(settings.botBackup?.telegramEnabled || false);
    setTelegramBotToken(settings.botBackup?.telegramBotToken || '');
    setTelegramAdminChatIds(settings.botBackup?.telegramAdminChatIds || '');
    setTelegramWarehouseChatIds(settings.botBackup?.telegramWarehouseChatIds || '');
    setBaleEnabled(settings.botBackup?.baleEnabled || false);
    setBaleBotToken(settings.botBackup?.baleBotToken || '');
    setBaleAdminChatIds(settings.botBackup?.baleAdminChatIds || '');
    setBaleWarehouseChatIds(settings.botBackup?.baleWarehouseChatIds || '');
    setAutoSendBijakToWarehouseBot(settings.botBackup?.autoSendBijakToWarehouseBot ?? true);
    setAutoSendInvoiceToCustomerBot(settings.botBackup?.autoSendInvoiceToCustomerBot ?? true);
    setRequireReceiptBeforePurchase(settings.warehouseWorkflow?.requireReceiptBeforePurchase ?? true);
    setExemptYarnFromReceipt(settings.warehouseWorkflow?.exemptYarnFromReceipt ?? true);
    setAutoPrintLabelOnScale(settings.warehouseWorkflow?.autoPrintLabelOnScale ?? true);
  }, [settings]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({
      companyName,
      tagline,
      financialYear,
      currency,
      enableTax,
      autoGenerateVouchers,
      taxRate: enableTax ? taxRate : 0,
      defaultTaxRate: taxRate,
      nationalCode,
      economicCode,
      phone,
      postalCode,
      address,
      invoiceFooterNote,
      warehouseWorkflow: {
        requireReceiptBeforePurchase,
        exemptYarnFromReceipt,
        autoPrintLabelOnScale,
      },
      botBackup: {
        enabled: botEnabled,
        intervalHours: Number(botIntervalHours) || 6,
        telegramEnabled,
        telegramBotToken,
        telegramAdminChatIds,
        telegramWarehouseChatIds,
        baleEnabled,
        baleBotToken,
        baleAdminChatIds,
        baleWarehouseChatIds,
        autoSendBijakToWarehouseBot,
        autoSendInvoiceToCustomerBot,
        lastSentTimestamp: settings.botBackup?.lastSentTimestamp,
      },
    });
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2500);
  };

  const handleSendBotTestNow = async () => {
    setIsSendingBotTest(true);
    setBotTestResults(null);
    try {
      // Save latest settings first
      updateSettings({
        botBackup: {
          enabled: botEnabled,
          intervalHours: Number(botIntervalHours) || 6,
          telegramEnabled,
          telegramBotToken,
          telegramAdminChatIds,
          telegramWarehouseChatIds,
          baleEnabled,
          baleBotToken,
          baleAdminChatIds,
          baleWarehouseChatIds,
          autoSendBijakToWarehouseBot,
          autoSendInvoiceToCustomerBot,
          lastSentTimestamp: settings.botBackup?.lastSentTimestamp,
        },
      });

      const res = await triggerBotBackupNow();
      setBotTestResults(res);
    } catch (err: any) {
      setBotTestResults([
        {
          platform: 'telegram',
          targetChatId: '-',
          success: false,
          message: err?.message || 'خطا در ارسال پشتیبان به ربات',
        },
      ]);
    } finally {
      setIsSendingBotTest(false);
    }
  };

  const handleAddNewYear = () => {
    if (!newYearInput.trim()) return;
    createNewFinancialYear(newYearInput.trim());
    setNewYearInput('');
    setShowAddYear(false);
  };

  const [sqlFeedback, setSqlFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.sql')) {
      setSqlFeedback({ type: 'error', text: 'فقط فایل پشتیبان PostgreSQL با پسوند .sql مجاز است.' });
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const content = evt.target?.result as string;
      if (content) {
        const res = await importDatabaseSQL(content);
        if (res.ok) {
          setSqlFeedback({ type: 'success', text: 'پایگاه‌داده PostgreSQL با موفقیت از فایل .sql بازیابی شد.' });
        } else {
          setSqlFeedback({ type: 'error', text: res.error || 'فرمت فایل پشتیبان SQL نامعتبر است.' });
        }
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-3 animate-in fade-in duration-150">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[#171717] tracking-tight">
            تنظیمات عمومی، مالیات، سال مالی و پشتیبان‌گیری
          </h2>
          <p className="text-[11px] text-[#5C5C57]">
            پیکربندی هویت تجاری، مالیات بر ارزش افزوده، ربات‌های تلگرام و بله و مدیریت سال‌های مالی
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setIsYearEndModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5 text-[#5C5C57]" />
            <span>بستن سال مالی</span>
          </button>
          <button
            type="button"
            onClick={() => setIsBackupModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold transition whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#0F5C52]" />
            <span>آرشیو بکاپ‌ها ({autoBackupSnapshots.length})</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Main 2 Cols: Form */}
        <form onSubmit={handleSubmit} className="lg:col-span-2 bg-white rounded-xl border border-[#E5E5DF] p-3.5 sm:p-4 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-[#EFEFEA] pb-3">
            <div className="font-bold text-[#171717] text-sm flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#0F5C52]" />
              <span>مشخصات شرکت و کسب‌وکار</span>
            </div>
            {savedSuccess && (
              <span className="flex items-center gap-1 text-[#0F5C52] font-semibold text-xs animate-in fade-in">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>تنظیمات ذخیره شد</span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="ledger-label">نام شرکت / فروشگاه (چاپ در سربرگ)</label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="مثال: فروشگاه بازرگانی آفتاب"
                className="ledger-input font-semibold"
                required
              />
            </div>
            <div>
              <label className="ledger-label">شعار یا عنوان فرعی سربرگ فاکتور</label>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="مثال: پخش عمده و خرده..."
                className="ledger-input"
              />
            </div>
            <div>
              <label className="ledger-label">سال مالی فعال فعلی</label>
              {financialYears.length === 0 ? (
                <div className="flex items-center gap-2 py-1.5">
                  <span className="text-[#B91C1C] font-semibold text-xs">تعریف نشده</span>
                  <button
                    type="button"
                    onClick={() => setShowAddYear(true)}
                    className="px-2.5 py-1 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-[11px] font-semibold"
                  >
                    + تعریف سال مالی
                  </button>
                </div>
              ) : (
                <select
                  value={financialYear}
                  onChange={(e) => setFinancialYear(e.target.value)}
                  className="ledger-input font-mono font-semibold"
                >
                  {financialYears.map((fy) => (
                    <option key={fy.year} value={fy.year}>
                      {fy.title} {fy.isClosed ? '(بسته شده)' : '(فعال)'}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Tax Settings Section */}
          <div className="p-4 bg-[#FBFBF9] rounded-xl border border-[#EFEFEA] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Percent className="w-4 h-4 text-[#0F5C52] shrink-0" />
                <div>
                  <div className="font-bold text-[#171717] text-xs">تنظیمات مالیات بر ارزش افزوده (VAT)</div>
                  <div className="text-[11px] text-[#5C5C57] mt-0.5">
                    تعیین فعال یا غیرفعال بودن پیش‌فرض مالیات بر ارزش افزوده هنگام ثبت فاکتورهای جدید
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setEnableTax(!enableTax)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-xs transition shrink-0 ${
                  enableTax
                    ? 'bg-[#0F5C52] text-white'
                    : 'bg-[#EFEFEA] text-[#5C5C57] hover:bg-[#E5E5DF]'
                }`}
              >
                {enableTax ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>فعال ({taxRate}٪)</span>
                  </>
                ) : (
                  <span>غیرفعال (۰٪)</span>
                )}
              </button>
            </div>

            {enableTax && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#EFEFEA]">
                <div>
                  <label className="ledger-label">درصد پیش‌فرض مالیات و عوارض (%)</label>
                  <input
                    type="number"
                    value={taxRate}
                    min={0}
                    max={100}
                    onChange={(e) => setTaxRate(parseFloat(e.target.value) || 0)}
                    className="ledger-input font-mono font-bold text-left"
                  />
                </div>
                <div className="flex flex-col justify-center text-[11px] text-[#5C5C57]">
                  <span>هنگام افزودن هر ردیف کالا به فاکتور خرید یا فروش، این درصد به صورت خودکار محاسبه خواهد شد.</span>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="ledger-label">واحد پول کل نرم‌افزار</label>
              <div className="grid grid-cols-2 gap-1 bg-[#EFEFEA] p-1 rounded-xl">
                {(['تومان', 'ریال'] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => {
                      setCurrency(unit);
                      updateSettings({ currency: unit });
                    }}
                    className={`py-1.5 rounded-lg font-semibold text-xs transition ${
                      currency === unit
                        ? 'bg-white text-[#171717] shadow-2xs'
                        : 'text-[#5C5C57] hover:text-[#171717]'
                    }`}
                  >
                    {unit}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="ledger-label">شناسه ملی / کد ملی</label>
              <input
                type="text"
                value={nationalCode}
                onChange={(e) => setNationalCode(e.target.value)}
                placeholder="10103284920"
                className="ledger-input font-mono text-left"
              />
            </div>
            <div>
              <label className="ledger-label">کد اقتصادی</label>
              <input
                type="text"
                value={economicCode}
                onChange={(e) => setEconomicCode(e.target.value)}
                placeholder="411111111111"
                className="ledger-input font-mono text-left"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="ledger-label">تلفن‌های تماس فروشگاه</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="02188888888"
                className="ledger-input font-mono text-left"
              />
            </div>
            <div>
              <label className="ledger-label">کد پستی</label>
              <input
                type="text"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="1599999999"
                className="ledger-input font-mono text-left"
              />
            </div>
            <div>
              <label className="ledger-label">آدرس رسمی شرکت / سربرگ فاکتورها</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="تهران، خیابان ولیعصر..."
                className="ledger-input"
              />
            </div>
          </div>

          <div>
            <label className="ledger-label">
              متن و شرایط ثابت پایین فاکتورهای چاپی
            </label>
            <input
              type="text"
              value={invoiceFooterNote}
              onChange={(e) => setInvoiceFooterNote(e.target.value)}
              placeholder="مثال: کلیه کالاها دارای ضمانت سلامت فیزیکی می‌باشند."
              className="ledger-input"
            />
          </div>

          {/* Automation Checkbox */}
          <div className="p-3.5 bg-[#FBFBF9] rounded-xl border border-[#EFEFEA]">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoGenerateVouchers}
                onChange={(e) => setAutoGenerateVouchers(e.target.checked)}
                className="mt-0.5 accent-[#0F5C52]"
              />
              <div>
                <div className="font-semibold text-[#171717]">صدور خودکار اسناد حسابداری دوبل</div>
                <div className="text-[#5C5C57] text-[11px] mt-0.5">
                  با فعال بودن این گزینه، هنگام ثبت فاکتورهای فروش، خرید، مرجوعی، تسویه‌ها و تراکنش‌های جاری شرکا، سند دوبل متناظر بلافاصله صادر می‌گردد.
                </div>
              </div>
            </label>
          </div>

          {/* Warehouse Receipt, Scale & Yarn Exemption Workflow Settings */}
          <div className="p-4 bg-[#ECF5F3]/50 rounded-xl border border-[#C6E2DC] space-y-3">
            <div className="font-bold text-[#0F5C52] text-xs flex items-center gap-2">
              <Layers className="w-4 h-4 shrink-0" />
              <span>قوانین رسید انبار، باسکول و فاکتور خرید</span>
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer bg-white p-3 rounded-lg border border-[#E5E5DF]">
              <input
                type="checkbox"
                checked={requireReceiptBeforePurchase}
                onChange={(e) => setRequireReceiptBeforePurchase(e.target.checked)}
                className="mt-0.5 accent-[#0F5C52]"
              />
              <div>
                <div className="font-semibold text-[#171717]">
                  الزام ثبت رسید انبار (باسکول) پیش از فاکتور خرید سایر کالاها
                </div>
                <div className="text-[#5C5C57] text-[11px] mt-0.5">
                  خرید کالاهای <strong>پارچه</strong> همیشه نیازمند رسید انبار و توزین روی باسکول است. با فعال بودن این گزینه، سایر کالاها نیز (به‌جز نخ در صورت فعال بودن گزینه زیر) پیش از فاکتور خرید نیازمند رسید انبار خواهند بود.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer bg-white p-3 rounded-lg border border-[#E5E5DF]">
              <input
                type="checkbox"
                checked={exemptYarnFromReceipt}
                onChange={(e) => setExemptYarnFromReceipt(e.target.checked)}
                className="mt-0.5 accent-[#0F5C52]"
              />
              <div>
                <div className="font-semibold text-[#171717]">
                  امکان ثبت فاکتور خرید «نخ» بدون رسید انبار
                </div>
                <div className="text-[#5C5C57] text-[11px] mt-0.5">
                  با فعال بودن این گزینه، فاکتور خرید کالاهای نخ (کیلوگرم / کارتن) بدون نیاز به رسید انبار قبلی قابل ثبت مستقیم است. با غیرفعال کردن آن، نخ نیز مشمول رسید انبار خواهد شد.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer bg-white p-3 rounded-lg border border-[#E5E5DF]">
              <input
                type="checkbox"
                checked={autoPrintLabelOnScale}
                onChange={(e) => setAutoPrintLabelOnScale(e.target.checked)}
                className="mt-0.5 accent-[#0F5C52]"
              />
              <div>
                <div className="font-semibold text-[#171717]">
                  باز شدن آنی چاپ لیبل بلافاصله پس از توزین روی باسکول
                </div>
                <div className="text-[#5C5C57] text-[11px] mt-0.5">
                  در ایستگاه باسکول و رسید انبار، به محض انتخاب کالا و تایید وزن، لیبل QR صادر و آماده چاپ فوری روی لیبل‌پرینتر می‌شود.
                </div>
              </div>
            </label>
          </div>

          {/* Telegram & Bale Bot Configuration */}
          <div className="p-4 bg-[#FBFBF9] rounded-xl border border-[#E5E5DF] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EFEFEA] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-[#ECF5F3] text-[#0F5C52] rounded-lg flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-[#171717] text-xs">
                    ربات‌های تلگرام و بله (بیجک انبار، فاکتور مشتری و بکاپ خودکار)
                  </div>
                  <div className="text-[11px] text-[#5C5C57] mt-0.5">
                    ارسال بیجک بدون فی به گروه انبار، ارسال فاکتور نهایی برای مشتری و بکاپ ساعتی
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setBotEnabled(!botEnabled)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-xs transition shrink-0 ${
                  botEnabled
                    ? 'bg-[#0F5C52] text-white'
                    : 'bg-[#EFEFEA] text-[#5C5C57] hover:bg-[#E5E5DF]'
                }`}
              >
                {botEnabled ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>بکاپ ساعتی فعال</span>
                  </>
                ) : (
                  <span>بکاپ ساعتی غیرفعال</span>
                )}
              </button>
            </div>

            <div className="space-y-4">
              {botEnabled && (
                <div className="p-3 bg-white rounded-xl border border-[#E5E5DF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#0F5C52]" />
                    <div>
                      <div className="font-semibold text-[#171717] text-xs">بازه زمانی ارسال خودکار فایل پشتیبان</div>
                      <div className="text-[11px] text-[#5C5C57]">هر چند ساعت یکبار نسخه پشتیبان به ادمین‌ها ارسال شود؟</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={botIntervalHours}
                      onChange={(e) => setBotIntervalHours(Number(e.target.value))}
                      className="ledger-input py-1.5 text-xs w-auto"
                    >
                      <option value={1}>هر ۱ ساعت یکبار</option>
                      <option value={2}>هر ۲ ساعت یکبار</option>
                      <option value={4}>هر ۴ ساعت یکبار</option>
                      <option value={6}>هر ۶ ساعت یکبار (پیشنهادی)</option>
                      <option value={12}>هر ۱۲ ساعت یکبار</option>
                      <option value={24}>هر ۲۴ ساعت یکبار (روزانه)</option>
                    </select>

                    <button
                      type="button"
                      onClick={handleSendBotTestNow}
                      disabled={isSendingBotTest}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 text-white rounded-lg font-semibold text-xs transition shrink-0"
                    >
                      {isSendingBotTest ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>در حال ارسال...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>ارسال تستی بکاپ</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Workflow Automation Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-start gap-2.5 p-3 bg-white rounded-xl border border-[#E5E5DF] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSendBijakToWarehouseBot}
                    onChange={(e) => setAutoSendBijakToWarehouseBot(e.target.checked)}
                    className="mt-0.5 accent-[#0F5C52]"
                  />
                  <div>
                    <div className="font-semibold text-[#171717] text-xs">ارسال خودکار بیجک بدون فی به گروه انبار</div>
                    <div className="text-[11px] text-[#5C5C57] mt-0.5">
                      پس از صدور حواله خروج توسط کارفرما، رسید بدون فی برای گروه انبار ارسال شود.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 bg-white rounded-xl border border-[#E5E5DF] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSendInvoiceToCustomerBot}
                    onChange={(e) => setAutoSendInvoiceToCustomerBot(e.target.checked)}
                    className="mt-0.5 accent-[#0F5C52]"
                  />
                  <div>
                    <div className="font-semibold text-[#171717] text-xs">ارسال خودکار فاکتور نهایی در ربات برای مشتری</div>
                    <div className="text-[11px] text-[#5C5C57] mt-0.5">
                      پس از اسکن طاقه‌ها و تایید وزن، فایل فاکتور نهایی برای شناسه تلگرام/بله مشتری ارسال شود.
                    </div>
                  </div>
                </label>
              </div>

              {/* Test Results Banner */}
              {botTestResults && (
                <div className="p-3.5 bg-white border border-[#E5E5DF] rounded-xl text-xs space-y-1.5">
                  <div className="font-bold text-[#171717] border-b border-[#EFEFEA] pb-1.5 flex items-center justify-between">
                    <span>گزارش آخرین ارسال:</span>
                    <button
                      type="button"
                      onClick={() => setBotTestResults(null)}
                      className="text-[#8A8A82] hover:text-[#171717] text-[10px]"
                    >
                      بستن
                    </button>
                  </div>
                  {botTestResults.length === 0 ? (
                    <div className="text-[#B45309] text-[11px]">هیچ کانال تلگرام یا بله‌ای فعال/تنظیم نشده است.</div>
                  ) : (
                    botTestResults.map((r, i) => (
                      <div key={i} className="flex items-center justify-between text-[11px]">
                        <span className="flex items-center gap-1.5 text-[#171717]">
                          <span className={r.success ? 'text-[#15803D] font-bold' : 'text-[#B91C1C] font-bold'}>
                            {r.success ? '✓' : '✗'}
                          </span>
                          <span>
                            {r.platform === 'telegram' ? 'ربات تلگرام' : 'ربات بله'} (چت: {r.targetChatId})
                          </span>
                        </span>
                        <span className={r.success ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                          {r.message}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Telegram Bot Config */}
                <div className="p-4 bg-white rounded-xl border border-[#E5E5DF] space-y-3">
                  <div className="flex items-center justify-between border-b border-[#EFEFEA] pb-2.5">
                    <span className="font-bold text-[#171717] text-xs">تنظیمات ربات تلگرام</span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={telegramEnabled}
                        onChange={(e) => setTelegramEnabled(e.target.checked)}
                        className="accent-[#0F5C52]"
                      />
                      <span className="text-[11px] font-semibold text-[#5C5C57]">فعال‌سازی</span>
                    </label>
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <label className="ledger-label">توکن ربات تلگرام (Bot Token)</label>
                      <input
                        type="password"
                        value={telegramBotToken}
                        onChange={(e) => setTelegramBotToken(e.target.value)}
                        placeholder="مثال: 123456789:AAHk..."
                        disabled={!telegramEnabled}
                        className="ledger-input disabled:bg-[#F7F7F5] font-mono text-left text-xs"
                      />
                      <div className="text-[10px] text-[#8A8A82] mt-1">
                        از طریق @BotFather در تلگرام ساخته می‌شود.
                      </div>
                    </div>

                    <div>
                      <label className="ledger-label">شناسه عددی چت ادمین‌ها (جهت بکاپ)</label>
                      <textarea
                        rows={2}
                        value={telegramAdminChatIds}
                        onChange={(e) => setTelegramAdminChatIds(e.target.value)}
                        placeholder="مثال: 123456789, 987654321"
                        disabled={!telegramEnabled}
                        className="ledger-input disabled:bg-[#F7F7F5] font-mono text-left text-xs"
                      />
                    </div>

                    <div>
                      <label className="ledger-label">شناسه گروه انبار تلگرام (جهت بیجک بدون فی)</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={telegramWarehouseChatIds}
                        onChange={(e) => setTelegramWarehouseChatIds(e.target.value)}
                        placeholder="مثال: -1001234567890"
                        disabled={!telegramEnabled}
                        className="ledger-input disabled:bg-[#F7F7F5] font-mono text-left text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* Bale Bot Config */}
                <div className="p-4 bg-white rounded-xl border border-[#E5E5DF] space-y-3">
                  <div className="flex items-center justify-between border-b border-[#EFEFEA] pb-2.5">
                    <span className="font-bold text-[#171717] text-xs">تنظیمات ربات بله (Bale)</span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={baleEnabled}
                        onChange={(e) => setBaleEnabled(e.target.checked)}
                        className="accent-[#0F5C52]"
                      />
                      <span className="text-[11px] font-semibold text-[#5C5C57]">فعال‌سازی</span>
                    </label>
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <label className="ledger-label">توکن ربات بله (Bale Bot Token)</label>
                      <input
                        type="password"
                        value={baleBotToken}
                        onChange={(e) => setBaleBotToken(e.target.value)}
                        placeholder="مثال: 123456789:abcdef..."
                        disabled={!baleEnabled}
                        className="ledger-input disabled:bg-[#F7F7F5] font-mono text-left text-xs"
                      />
                      <div className="text-[10px] text-[#8A8A82] mt-1">
                        از طریق بازوی @BotFather در پیام‌رسان بله دریافت می‌شود.
                      </div>
                    </div>

                    <div>
                      <label className="ledger-label">شناسه چت ادمین‌های بله (جهت بکاپ)</label>
                      <textarea
                        rows={2}
                        value={baleAdminChatIds}
                        onChange={(e) => setBaleAdminChatIds(e.target.value)}
                        placeholder="مثال: 123456789, 987654321"
                        disabled={!baleEnabled}
                        className="ledger-input disabled:bg-[#F7F7F5] font-mono text-left text-xs"
                      />
                    </div>

                    <div>
                      <label className="ledger-label">شناسه گروه انبار بله (جهت بیجک بدون فی)</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={baleWarehouseChatIds}
                        onChange={(e) => setBaleWarehouseChatIds(e.target.value)}
                        placeholder="مثال: 123456789"
                        disabled={!baleEnabled}
                        className="ledger-input disabled:bg-[#F7F7F5] font-mono text-left text-xs"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* PostgreSQL-backed Bot Dispatch History */}
            <div className="pt-3 border-t border-[#EFEFEA] space-y-2">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-[#171717] text-[11px] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-[#0F5C52]" />
                  <span>تاریخچه ارسال‌های ربات ({botBackupLogs.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() => refreshServerDiagnostics()}
                  className="text-[10px] px-2 py-1 bg-white border border-[#E5E5DF] rounded-lg hover:bg-[#F7F7F5] font-semibold text-[#5C5C57] flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>بروزرسانی</span>
                </button>
              </div>

              {botBackupLogs.length === 0 ? (
                <div className="p-2.5 bg-white border border-dashed border-[#E5E5DF] rounded-lg text-[11px] text-[#8A8A82]">
                  هنوز گزارشی از ارسال ربات ثبت نشده است.
                </div>
              ) : (
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {botBackupLogs.slice(0, 8).map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white border border-[#EFEFEA] rounded-lg text-[11px]"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span
                          className={`font-semibold text-[10px] ${
                            log.status === 'success' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {log.status === 'success' ? 'موفق' : 'ناموفق'}
                        </span>
                        <span className="font-semibold text-[#171717]">
                          {log.platform === 'bale' ? 'بله' : 'تلگرام'}
                        </span>
                        <span className="font-mono text-[#8A8A82]">{log.target_chat_id}</span>
                        <span className="text-[#5C5C57] truncate">{log.message}</span>
                      </div>
                      <div className="font-mono text-[10px] text-[#8A8A82] shrink-0">
                        v{log.db_version} • {log.file_size_kb}KB
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-[#EFEFEA]">
            <button
              type="submit"
              className="flex items-center gap-1.5 px-5 py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold transition"
            >
              <Save className="w-4 h-4" />
              <span>ذخیره تغییرات تنظیمات</span>
            </button>
          </div>
        </form>

        {/* Side Column: PostgreSQL & Financial Years & Backup */}
        <div className="space-y-4 text-xs">
          {/* Database Engine Card */}
          <div className="bg-white rounded-2xl border border-[#E5E5DF] p-4 space-y-3">
            <div className="font-bold text-[#171717] text-xs flex items-center justify-between border-b border-[#EFEFEA] pb-2.5">
              <div className="flex items-center gap-1.5">
                <Database className="w-4 h-4 text-[#0F5C52]" />
                <span>پایگاه‌داده متمرکز PostgreSQL</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 bg-[#F2F2EE] text-[#5C5C57] rounded-md font-mono font-semibold">
                v{dbEngineInfo.version} • #{dbEngineInfo.seqId}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 bg-[#FBFBF9] rounded-xl border border-[#EFEFEA]">
                <span className="text-[#8A8A82] block text-[10px]">حالت موتور</span>
                <span className="font-semibold text-[#171717] mt-0.5 block">
                  {dbEngineInfo.dbEngine === 'postgresql-external' ? 'سرور PostgreSQL مجزا' : 'PostgreSQL داخلی'}
                </span>
              </div>
              <div className="p-2.5 bg-[#FBFBF9] rounded-xl border border-[#EFEFEA]">
                <span className="text-[#8A8A82] block text-[10px]">کلاینت‌های متصل</span>
                <span className="font-mono font-bold text-[#0F5C52] mt-0.5 block tabular-nums">
                  {dbEngineInfo.connectedClients || 1} دستگاه آنلاین
                </span>
              </div>
            </div>

            {dbEngineInfo.lanUrls && dbEngineInfo.lanUrls.length > 0 && (
              <div className="p-2.5 bg-[#ECF5F3]/70 border border-[#C6E2DC] rounded-xl space-y-1">
                <div className="text-[10px] font-semibold text-[#0F5C52] flex items-center gap-1">
                  <Network className="w-3 h-3" />
                  <span>لینک شبکه اشتراک دیتابیس شرکت:</span>
                </div>
                {dbEngineInfo.lanUrls.map((url) => (
                  <div key={url} dir="ltr" className="font-mono text-[11px] text-[#171717] font-semibold truncate">
                    {url}
                  </div>
                ))}
              </div>
            )}

            {/* Electron Server/Client Mode Controls */}
            {electronStatus && (
              <div className="p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-2">
                <div className="font-semibold text-[#171717] text-[11px] flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Server className="w-3.5 h-3.5 text-[#0F5C52]" />
                    <span>تنظیمات سرور شبکه</span>
                  </span>
                  <span className="font-mono text-[10px] text-[#5C5C57]">
                    {electronStatus.mode === 'server' ? 'حالت سرور' : 'حالت کلاینت'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    value={electronPortInput}
                    onChange={(e) => setElectronPortInput(e.target.value)}
                    className="w-20 bg-white border border-[#E5E5DF] rounded-lg px-2 py-1 font-mono text-center text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.electronAPI) return;
                      try {
                        const st = await window.electronAPI.setServerPort(Number(electronPortInput) || 3000);
                        setElectronStatus(st);
                        setElectronFeedback(`پورت سرور روی ${st.port} تنظیم شد.`);
                      } catch (e: any) {
                        setElectronFeedback(e?.message || 'خطا در تغییر پورت');
                      }
                    }}
                    className="px-2.5 py-1 bg-[#0F5C52] text-white rounded-lg font-semibold text-[10px]"
                  >
                    ذخیره پورت
                  </button>
                  <button
                    type="button"
                    onClick={() => window.electronAPI?.openDataDirectory()}
                    className="px-2 py-1 bg-white border border-[#E5E5DF] rounded-lg text-[#5C5C57] font-semibold text-[10px] flex items-center gap-1"
                  >
                    <FolderOpen className="w-3 h-3 text-[#B45309]" />
                    <span>پوشه دیتابیس</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    dir="ltr"
                    value={remoteUrlInput}
                    onChange={(e) => setRemoteUrlInput(e.target.value)}
                    placeholder="http://192.168.1.50:3000"
                    className="flex-1 bg-white border border-[#E5E5DF] rounded-lg px-2 py-1 font-mono text-[10px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.electronAPI || !remoteUrlInput.trim()) return;
                      const st = await window.electronAPI.connectRemoteServer(remoteUrlInput.trim());
                      setElectronStatus(st);
                      setElectronFeedback(`اتصال به سرور ${remoteUrlInput.trim()} برقرار شد.`);
                    }}
                    className="px-2 py-1 bg-[#171717] text-white rounded-lg font-semibold text-[10px]"
                  >
                    اتصال کلاینت
                  </button>
                </div>

                {electronStatus.mode === 'client' && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.electronAPI) return;
                      const st = await window.electronAPI.switchMode('server', '');
                      setElectronStatus(st);
                      setElectronFeedback('سرور محلی PostgreSQL فعال شد.');
                    }}
                    className="w-full py-1.5 bg-[#0F5C52] text-white rounded-lg font-semibold text-[10px]"
                  >
                    بازگشت به حالت سرور محلی PostgreSQL
                  </button>
                )}

                {electronFeedback && (
                  <div className="text-[10px] font-semibold text-[#0F5C52]">{electronFeedback}</div>
                )}
              </div>
            )}

            {/* Recent Chronological Sync Mutations */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-semibold text-[#5C5C57]">
                <span>آخرین تغییرات همگام‌سازی:</span>
                <button
                  type="button"
                  onClick={() => refreshServerDiagnostics()}
                  className="text-[#0F5C52] hover:underline"
                >
                  بروزرسانی
                </button>
              </div>
              {syncMutations.length === 0 ? (
                <div className="text-[10px] text-[#8A8A82]">در انتظار ثبت اولین تراکنش همگام‌سازی...</div>
              ) : (
                <div className="max-h-28 overflow-y-auto space-y-1">
                  {syncMutations.slice(0, 5).map((m) => (
                    <div
                      key={m.seq_id}
                      className="flex items-center justify-between bg-[#FBFBF9] border border-[#EFEFEA] px-2 py-1 rounded text-[10px] font-mono"
                    >
                      <span className="text-[#5C5C57] truncate">
                        #{m.seq_id} • v{m.version} • {m.operation}
                      </span>
                      <span className="text-[#8A8A82] shrink-0">{m.client_id.slice(0, 12)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Financial Years Card */}
          <div className="bg-white rounded-2xl border border-[#E5E5DF] p-4 space-y-3">
            <div className="font-bold text-[#171717] text-xs flex items-center justify-between border-b border-[#EFEFEA] pb-2.5">
              <div className="flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#0F5C52]" />
                <span>مدیریت سال‌های مالی</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddYear(!showAddYear)}
                className="text-[11px] text-[#0F5C52] hover:underline font-semibold flex items-center gap-0.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>سال جدید</span>
              </button>
            </div>

            {showAddYear && (
              <div className="p-2.5 bg-[#FBFBF9] rounded-xl border border-[#EFEFEA] space-y-2">
                <label className="ledger-label text-[11px]">شماره سال مالی جدید (مثلاً ۱۴۰۴)</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newYearInput}
                    onChange={(e) => setNewYearInput(e.target.value)}
                    placeholder="1404"
                    className="ledger-input py-1.5 font-mono text-center"
                  />
                  <button
                    type="button"
                    onClick={handleAddNewYear}
                    className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold"
                  >
                    ثبت
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {financialYears.length === 0 ? (
                <div className="p-3 text-center text-[#8A8A82] bg-[#FBFBF9] rounded-xl text-xs">
                  هیچ سال مالی تعریف نشده است.
                </div>
              ) : (
                financialYears.map((fy) => {
                  const isActive = fy.year === settings.financialYear;
                  return (
                    <div
                      key={fy.year}
                      className={`flex items-center justify-between p-2.5 rounded-xl border ${
                        isActive
                          ? 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0F5C52] font-semibold'
                          : 'bg-[#FBFBF9] border-[#EFEFEA] text-[#5C5C57]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs">{fy.year}</span>
                        <span className="text-[11px] truncate">{fy.title}</span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {fy.isClosed ? (
                          <span className="text-[10px] text-[#8A8A82] font-medium">بسته شده</span>
                        ) : (
                          <span className="text-[10px] text-[#15803D] font-semibold">فعال</span>
                        )}

                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => switchFinancialYear(fy.year)}
                            className="text-[10px] text-[#0F5C52] hover:underline font-semibold px-1"
                          >
                            انتخاب
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsYearEndModalOpen(true)}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-[#FBFBF9] hover:bg-[#ECF5F3] text-[#171717] hover:text-[#0F5C52] border border-[#E5E5DF] rounded-xl font-semibold transition"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>عملیات بستن سال مالی</span>
            </button>
          </div>

          {/* Backup & Database Maintenance (PostgreSQL SQL ONLY) */}
          <div className="bg-white rounded-2xl border border-[#E5E5DF] p-4 space-y-3">
            <div className="font-bold text-[#171717] text-xs flex items-center justify-between border-b border-[#EFEFEA] pb-2.5">
              <div className="flex items-center gap-1.5">
                <Database className="w-4 h-4 text-[#0F5C52]" />
                <span>پشتیبان‌گیری اختصاصی PostgreSQL</span>
              </div>
              <span className="text-[10px] text-[#0F5C52] font-semibold font-mono">
                SQL Dump (.sql)
              </span>
            </div>

            <p className="text-[#5C5C57] text-[11px] leading-relaxed">
              پشتیبان‌گیری و بازیابی سامانه به‌صورت انحصاری در قالب استاندارد <strong className="font-mono text-[#171717]">PostgreSQL (.sql)</strong> انجام می‌شود و قابل اجرا در pgAdmin و psql نیز هست.
            </p>

            {sqlFeedback && (
              <div
                className={`p-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-2 border ${
                  sqlFeedback.type === 'success'
                    ? 'bg-[#ECF5F3] text-[#0F5C52] border-[#C6E2DC]'
                    : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                }`}
              >
                {sqlFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{sqlFeedback.text}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setIsBackupModalOpen(true)}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold transition"
            >
              <History className="w-4 h-4" />
              <span>مدیریت آرشیو و بازیابی SQL ({autoBackupSnapshots.length})</span>
            </button>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => void exportDatabaseSQL()}
                className="flex items-center justify-center gap-1.5 py-2 px-2.5 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#E5E5DF] rounded-xl font-semibold transition text-[11px]"
              >
                <Download className="w-3.5 h-3.5 text-[#0F5C52]" />
                <span>دانلود SQL پستگرس</span>
              </button>

              <label className="flex items-center justify-center gap-1.5 py-2 px-2.5 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#E5E5DF] rounded-xl font-semibold cursor-pointer transition text-[11px]">
                <Upload className="w-3.5 h-3.5 text-[#5C5C57]" />
                <span>بازیابی فایل .sql</span>
                <input type="file" accept=".sql" onChange={handleFileUpload} className="hidden" />
              </label>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#FECACA] p-4 space-y-2.5">
            <div className="font-bold text-[#B91C1C] text-xs flex items-center gap-1.5 border-b border-[#FEE2E2] pb-2">
              <RefreshCw className="w-4 h-4 text-[#B91C1C]" />
              <span>بازنشانی به اطلاعات اولیه</span>
            </div>
            <p className="text-[#5C5C57] text-[11px] leading-relaxed">
              بازگرداندن کلیه اطلاعات به حالت پیش‌فرض (یک نسخه بکاپ ایمنی قبل از بازنشانی ذخیره خواهد شد).
            </p>
            {confirmResetOpen ? (
              <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-xl space-y-2">
                <p className="text-[11px] text-[#991B1B] font-semibold">
                  آیا از بازنشانی کل اطلاعات پایگاه‌داده اطمینان دارید؟
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetToDefaultData();
                      setConfirmResetOpen(false);
                      setSqlFeedback({ type: 'success', text: 'اطلاعات سامانه با موفقیت به حالت استاندارد بازنشانی شد.' });
                    }}
                    className="flex-1 py-1.5 px-2.5 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-lg text-[11px] font-semibold transition"
                  >
                    بله، بازنشانی شود
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(false)}
                    className="flex-1 py-1.5 px-2.5 bg-white text-[#5C5C57] border border-[#E5E5DF] hover:bg-[#F7F7F5] rounded-lg text-[11px] font-semibold transition"
                  >
                    انصراف
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="w-full py-2 px-3 bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-xl font-semibold transition"
              >
                بازنشانی دیتابیس
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Secure Server-Side API Proxy Gateway (Admin Only) */}
      {isAdmin && <ApiProxySecuritySection />}

      {/* Backup Modal */}
      {isBackupModalOpen && (
        <BackupManagerModal onClose={() => setIsBackupModalOpen(false)} />
      )}

      {/* Year-End Closing Modal */}
      {isYearEndModalOpen && (
        <YearEndClosingModal onClose={() => setIsYearEndModalOpen(false)} />
      )}
    </div>
  );
};


