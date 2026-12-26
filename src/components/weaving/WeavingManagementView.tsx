import React, { useState, useEffect, useMemo } from 'react';
import {
  Layers,
  Plus,
  ArrowUpRight,
  ArrowDownLeft,
  RotateCcw,
  Users,
  Printer,
  Download,
  Search,
  Edit3,
  Trash2,
  X,
  Info,
  PackageCheck,
  Scale,
  Percent,
  CheckCircle2,
  AlertCircle,
  FileText,
} from 'lucide-react';
import { useAccounting } from '../../context/AccountingContext';
import { useAuth } from '../../context/AuthContext';
import { getCurrentShamsiDate, toPersianDigits } from '../../utils/dateUtils';
import { getNextSequenceNumber } from '../../utils/sequenceUtils';
import { ShamsiDateInput } from '../common/ShamsiDateInput';
import {
  WeaverProfile,
  WeavingStoreData,
  WeavingTransaction,
  WeavingTransactionType,
  calculateFabricYarnConsumption,
  computeWeaverBalances,
  computeYarnTypeBalances,
  fetchServerWeavingStore,
  loadLocalWeavingStore,
  persistWeavingStore,
  roundWeightKg,
} from '../../utils/weavingStorage';

function formatKg(val: number): string {
  const rounded = roundWeightKg(val);
  return toPersianDigits(
    rounded.toLocaleString('en-US', {
      minimumFractionDigits: rounded % 1 === 0 ? 0 : 1,
      maximumFractionDigits: 3,
    })
  );
}

export const WeavingManagementView: React.FC = () => {
  const { invoices, settings } = useAccounting();
  const { hasPermission } = useAuth();
  const canEdit = hasPermission('canCreate') || hasPermission('canEdit');

  const [store, setStore] = useState<WeavingStoreData>(() => loadLocalWeavingStore());
  const [subTab, setSubTab] = useState<'balances' | 'ledger' | 'weavers'>('balances');
  const [selectedWeaverFilter, setSelectedWeaverFilter] = useState<string>('all');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | WeavingTransactionType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Modals
  const [txModalType, setTxModalType] = useState<WeavingTransactionType | null>(null);
  const [editingTx, setEditingTx] = useState<WeavingTransaction | null>(null);
  const [isWeaverModalOpen, setIsWeaverModalOpen] = useState(false);
  const [editingWeaver, setEditingWeaver] = useState<WeaverProfile | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Transaction Form State
  const [formWeaverId, setFormWeaverId] = useState('');
  const [formDate, setFormDate] = useState(getCurrentShamsiDate());
  const [formYarnType, setFormYarnType] = useState('');
  const [formYarnWeight, setFormYarnWeight] = useState('');
  const [formFabricType, setFormFabricType] = useState('');
  const [formRollsCount, setFormRollsCount] = useState('');
  const [formFabricWeight, setFormFabricWeight] = useState('');
  const [formWastePercent, setFormWastePercent] = useState('3');
  const [formInvoiceRef, setFormInvoiceRef] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');

  // Weaver Form State
  const [wvName, setWvName] = useState('');
  const [wvWorkshop, setWvWorkshop] = useState('');
  const [wvPhone, setWvPhone] = useState('');
  const [wvDefaultWaste, setWvDefaultWaste] = useState('3');
  const [wvNotes, setWvNotes] = useState('');
  const [wvError, setWvError] = useState('');

  // Sync from server on mount
  useEffect(() => {
    let mounted = true;
    void fetchServerWeavingStore().then((remote) => {
      if (mounted && remote) {
        setStore(remote);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const commitStore = (next: WeavingStoreData) => {
    const stamped = { ...next, updatedAt: new Date().toISOString() };
    setStore(stamped);
    void persistWeavingStore(stamped);
  };

  // Optional reference list of purchase invoices (strictly informational — zero accounting link)
  const purchaseInvoices = useMemo(
    () =>
      invoices
        .filter((i) => i.type === 'purchase')
        .sort((a, b) => (b.invoiceNumber || 0) - (a.invoiceNumber || 0))
        .slice(0, 60),
    [invoices]
  );

  // Known yarn types for fast datalist autocomplete
  const knownYarnTypes = useMemo(() => {
    const set = new Set<string>();
    store.transactions.forEach((t) => {
      if (t.yarnType?.trim()) set.add(t.yarnType.trim());
    });
    return Array.from(set);
  }, [store.transactions]);

  const weaverBalances = useMemo(
    () => computeWeaverBalances(store.weavers, store.transactions),
    [store.weavers, store.transactions]
  );

  const yarnTypeBalances = useMemo(
    () => computeYarnTypeBalances(store.transactions),
    [store.transactions]
  );

  // Totals for KPI strip
  const totals = useMemo(() => {
    return weaverBalances.reduce(
      (acc, row) => ({
        yarnOutKg: roundWeightKg(acc.yarnOutKg + row.yarnOutKg),
        rollsIn: acc.rollsIn + row.rollsIn,
        fabricInKg: roundWeightKg(acc.fabricInKg + row.fabricInKg),
        wasteKg: roundWeightKg(acc.wasteKg + row.wasteKg),
        consumedYarnKg: roundWeightKg(acc.consumedYarnKg + row.consumedYarnKg),
        yarnReturnKg: roundWeightKg(acc.yarnReturnKg + row.yarnReturnKg),
        remainingYarnKg: roundWeightKg(acc.remainingYarnKg + row.remainingYarnKg),
      }),
      {
        yarnOutKg: 0,
        rollsIn: 0,
        fabricInKg: 0,
        wasteKg: 0,
        consumedYarnKg: 0,
        yarnReturnKg: 0,
        remainingYarnKg: 0,
      }
    );
  }, [weaverBalances]);

  // Filtered ledger transactions
  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...store.transactions]
      .filter((tx) => {
        if (selectedWeaverFilter !== 'all' && tx.weaverId !== selectedWeaverFilter) return false;
        if (txTypeFilter !== 'all' && tx.type !== txTypeFilter) return false;
        if (dateFrom && tx.date < dateFrom) return false;
        if (dateTo && tx.date > dateTo) return false;
        if (q) {
          const hay = `${tx.weaverName} ${tx.yarnType} ${tx.fabricType || ''} ${tx.purchaseInvoiceRef || ''} ${tx.notes || ''} ${tx.receiptNumber}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return b.receiptNumber - a.receiptNumber;
      });
  }, [store.transactions, selectedWeaverFilter, txTypeFilter, searchQuery, dateFrom, dateTo]);

  // Open Weaver Modal
  const openWeaverModal = (weaver?: WeaverProfile) => {
    setWvError('');
    if (weaver) {
      setEditingWeaver(weaver);
      setWvName(weaver.name);
      setWvWorkshop(weaver.workshopName || '');
      setWvPhone(weaver.phone || '');
      setWvDefaultWaste(String(weaver.defaultWastePercent ?? 3));
      setWvNotes(weaver.notes || '');
    } else {
      setEditingWeaver(null);
      setWvName('');
      setWvWorkshop('');
      setWvPhone('');
      setWvDefaultWaste('3');
      setWvNotes('');
    }
    setIsWeaverModalOpen(true);
  };

  const handleSaveWeaver = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = wvName.trim();
    if (!cleanName) {
      setWvError('نام بافنده یا کارگاه بافندگی الزامی است.');
      return;
    }
    const wasteNum = Math.max(0, Math.min(100, parseFloat(wvDefaultWaste) || 0));

    if (editingWeaver) {
      const nextWeavers = store.weavers.map((w) =>
        w.id === editingWeaver.id
          ? {
              ...w,
              name: cleanName,
              workshopName: wvWorkshop.trim() || undefined,
              phone: wvPhone.trim() || undefined,
              defaultWastePercent: wasteNum,
              notes: wvNotes.trim() || undefined,
            }
          : w
      );
      const nextTxs = store.transactions.map((t) =>
        t.weaverId === editingWeaver.id ? { ...t, weaverName: cleanName } : t
      );
      commitStore({ ...store, weavers: nextWeavers, transactions: nextTxs });
    } else {
      const nextNum = store.weavers.length + 1;
      const newWeaver: WeaverProfile = {
        id: `wv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        code: `WV-${String(nextNum).padStart(2, '0')}`,
        name: cleanName,
        workshopName: wvWorkshop.trim() || undefined,
        phone: wvPhone.trim() || undefined,
        defaultWastePercent: wasteNum,
        notes: wvNotes.trim() || undefined,
        isActive: true,
        createdAt: getCurrentShamsiDate(),
      };
      commitStore({ ...store, weavers: [...store.weavers, newWeaver] });
    }

    setIsWeaverModalOpen(false);
  };

  const handleDeleteWeaver = (weaverId: string) => {
    const hasTxs = store.transactions.some((t) => t.weaverId === weaverId);
    if (hasTxs) {
      // Soft-archive if weaver already has ledger transactions
      commitStore({
        ...store,
        weavers: store.weavers.map((w) => (w.id === weaverId ? { ...w, isActive: !w.isActive } : w)),
      });
    } else {
      commitStore({
        ...store,
        weavers: store.weavers.filter((w) => w.id !== weaverId),
      });
    }
  };

  // Open Transaction Modal
  const openTxModal = (
    type: WeavingTransactionType,
    presetWeaverId?: string,
    txToEdit?: WeavingTransaction
  ) => {
    setFormError('');
    if (txToEdit) {
      setEditingTx(txToEdit);
      setTxModalType(txToEdit.type);
      setFormWeaverId(txToEdit.weaverId);
      setFormDate(txToEdit.date);
      setFormYarnType(txToEdit.yarnType || '');
      setFormYarnWeight(txToEdit.yarnWeightKg ? String(txToEdit.yarnWeightKg) : '');
      setFormFabricType(txToEdit.fabricType || '');
      setFormRollsCount(txToEdit.rollsCount ? String(txToEdit.rollsCount) : '');
      setFormFabricWeight(txToEdit.fabricWeightKg ? String(txToEdit.fabricWeightKg) : '');
      setFormWastePercent(String(txToEdit.wastePercent ?? 3));
      setFormInvoiceRef(txToEdit.purchaseInvoiceRef || '');
      setFormNotes(txToEdit.notes || '');
    } else {
      setEditingTx(null);
      setTxModalType(type);
      const defaultWv =
        store.weavers.find((w) => w.id === presetWeaverId) ||
        store.weavers.find((w) => w.isActive) ||
        store.weavers[0];
      setFormWeaverId(defaultWv?.id || '');
      setFormDate(getCurrentShamsiDate());
      setFormYarnType(knownYarnTypes[0] || '');
      setFormYarnWeight('');
      setFormFabricType('');
      setFormRollsCount('');
      setFormFabricWeight('');
      setFormWastePercent(String(defaultWv?.defaultWastePercent ?? 3));
      setFormInvoiceRef('');
      setFormNotes('');
    }
  };

  // Live preview for fabric receipt math
  const liveFabricCalc = useMemo(() => {
    const fWeight = parseFloat(formFabricWeight) || 0;
    const wPct = parseFloat(formWastePercent) || 0;
    return calculateFabricYarnConsumption(fWeight, wPct);
  }, [formFabricWeight, formWastePercent]);

  const currentWeaverBalanceForModal = useMemo(() => {
    if (!formWeaverId) return 0;
    const found = weaverBalances.find((b) => b.weaver.id === formWeaverId);
    return found ? found.remainingYarnKg : 0;
  }, [formWeaverId, weaverBalances]);

  const handleSaveTx = (e: React.FormEvent) => {
    e.preventDefault();
    if (!txModalType) return;

    const weaver = store.weavers.find((w) => w.id === formWeaverId);
    if (!weaver) {
      setFormError('ابتدا یک بافنده تعریف و انتخاب کنید.');
      return;
    }

    const cleanYarn = formYarnType.trim() || 'نخ عمومی';

    if (txModalType === 'yarn_out' || txModalType === 'yarn_return') {
      const kg = roundWeightKg(parseFloat(formYarnWeight) || 0);
      if (kg <= 0) {
        setFormError('لطفاً وزن معتبر نخ به کیلوگرم وارد کنید.');
        return;
      }

      const nextReceiptNo = editingTx
        ? editingTx.receiptNumber
        : getNextSequenceNumber(store.transactions, {
            getNumber: (t) => t.receiptNumber,
            getDate: (t) => t.date,
            activeFiscalYear: settings.financialYear,
            continueAcrossYears: false,
          });

      const record: WeavingTransaction = {
        id: editingTx?.id || `wtx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        receiptNumber: nextReceiptNo,
        type: txModalType,
        date: formDate || getCurrentShamsiDate(),
        weaverId: weaver.id,
        weaverName: weaver.name,
        yarnType: cleanYarn,
        yarnWeightKg: kg,
        purchaseInvoiceRef: txModalType === 'yarn_out' ? formInvoiceRef.trim() || undefined : undefined,
        notes: formNotes.trim() || undefined,
        createdAt: editingTx?.createdAt || new Date().toISOString(),
      };

      const nextTxs = editingTx
        ? store.transactions.map((t) => (t.id === editingTx.id ? record : t))
        : [record, ...store.transactions];

      commitStore({ ...store, transactions: nextTxs });
      setTxModalType(null);
      setEditingTx(null);
      return;
    }

    // fabric_in
    const rolls = Math.max(0, parseInt(formRollsCount, 10) || 0);
    const fWeight = roundWeightKg(parseFloat(formFabricWeight) || 0);
    const wPct = Math.max(0, Math.min(100, parseFloat(formWastePercent) || 0));

    if (rolls <= 0 && fWeight <= 0) {
      setFormError('لطفاً تعداد طاقه و وزن پارچه تحویلی (کیلوگرم) را وارد کنید.');
      return;
    }
    if (fWeight <= 0) {
      setFormError('وزن کل پارچه تحویلی (کیلوگرم) برای محاسبه ضایعات و کسر نخ الزامی است.');
      return;
    }

    const { wasteWeightKg, consumedYarnKg } = calculateFabricYarnConsumption(fWeight, wPct);
    const nextReceiptNo = editingTx
      ? editingTx.receiptNumber
      : getNextSequenceNumber(store.transactions, {
          getNumber: (t) => t.receiptNumber,
          getDate: (t) => t.date,
          activeFiscalYear: settings.financialYear,
          continueAcrossYears: false,
        });

    const record: WeavingTransaction = {
      id: editingTx?.id || `wtx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      receiptNumber: nextReceiptNo,
      type: 'fabric_in',
      date: formDate || getCurrentShamsiDate(),
      weaverId: weaver.id,
      weaverName: weaver.name,
      yarnType: cleanYarn,
      yarnWeightKg: 0,
      fabricType: formFabricType.trim() || 'پارچه خام',
      rollsCount: rolls,
      fabricWeightKg: fWeight,
      wastePercent: wPct,
      wasteWeightKg,
      consumedYarnKg,
      notes: formNotes.trim() || undefined,
      createdAt: editingTx?.createdAt || new Date().toISOString(),
    };

    const nextTxs = editingTx
      ? store.transactions.map((t) => (t.id === editingTx.id ? record : t))
      : [record, ...store.transactions];

    commitStore({ ...store, transactions: nextTxs });
    setTxModalType(null);
    setEditingTx(null);
  };

  const handleDeleteTx = (txId: string) => {
    commitStore({
      ...store,
      transactions: store.transactions.filter((t) => t.id !== txId),
    });
    setDeleteConfirmId(null);
  };

  const handleExportCsv = () => {
    const rows: string[][] = [
      [
        'کد بافنده',
        'نام بافنده',
        'کل نخ تحویلی (کیلو)',
        'تعداد طاقه دریافتی',
        'وزن پارچه دریافتی (کیلو)',
        'وزن ضایعات محاسبه‌شده (کیلو)',
        'نخ مصرف‌شده با ضایعات (کیلو)',
        'نخ سالم برگشتی (کیلو)',
        'مانده نخ نزد بافنده (کیلو)',
      ],
      ...weaverBalances.map((b) => [
        b.weaver.code,
        b.weaver.name,
        String(b.yarnOutKg),
        String(b.rollsIn),
        String(b.fabricInKg),
        String(b.wasteKg),
        String(b.consumedYarnKg),
        String(b.yarnReturnKg),
        String(b.remainingYarnKg),
      ]),
    ];

    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Weaving-Yarn-Balances-${getCurrentShamsiDate().replace(/\//g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3 pb-4">
      {/* Header & Independence Banner */}
      <div className="bg-white border border-[#E5E5DF] rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm sm:text-base font-extrabold text-[#171717]">
                  مدیریت نخ و بافندگی (گزارش مانده نخ نزد بافندگان)
                </h1>
                <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]">
                  گزارش مدیریتی — خارج از حسابداری و سود و زیان
                </span>
              </div>
              <p className="text-[11.5px] text-[#5C5C57] mt-0.5">
                ثبت تحویل نخ به بافنده، دریافت طاقه پارچه، کسر ضایعات با درصد دلخواه و محاسبه دقیق مانده نخ نزد هر بافنده
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0 no-print">
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => openTxModal('yarn_out')}
                  className="px-3 py-2 rounded-xl bg-[#0F5C52] hover:bg-[#0B463E] text-white text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>تحویل نخ به بافنده</span>
                </button>
                <button
                  type="button"
                  onClick={() => openTxModal('fabric_in')}
                  className="px-3 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  <span>دریافت طاقه پارچه</span>
                </button>
                <button
                  type="button"
                  onClick={() => openTxModal('yarn_return')}
                  className="px-2.5 py-2 rounded-xl bg-white hover:bg-[#F4F4F0] text-[#262624] border border-[#D8D8D0] text-xs font-semibold flex items-center gap-1 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#5C5C57]" />
                  <span>برگشت نخ</span>
                </button>
                <button
                  type="button"
                  onClick={() => openWeaverModal()}
                  className="px-2.5 py-2 rounded-xl bg-white hover:bg-[#F4F4F0] text-[#0F5C52] border border-[#C6E2DC] text-xs font-semibold flex items-center gap-1 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>بافنده جدید</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-2.5 py-2 rounded-xl bg-white hover:bg-[#F4F4F0] text-[#3F3F3B] border border-[#D8D8D0] text-xs font-medium flex items-center gap-1 transition"
              title="خروجی اکسل مانده بافندگان"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">اکسل</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-2.5 py-2 rounded-xl bg-white hover:bg-[#F4F4F0] text-[#3F3F3B] border border-[#D8D8D0] text-xs font-medium flex items-center gap-1 transition"
              title="چاپ گزارش"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">چاپ</span>
            </button>
          </div>
        </div>

        {/* Non-accounting clarity strip */}
        <div className="px-3 py-2 rounded-xl bg-[#F7F7F5] border border-[#E8E8E2] flex items-center gap-2 text-[11px] text-[#5C5C57]">
          <Info className="w-3.5 h-3.5 text-[#0F5C52] shrink-0" />
          <span>
            ثبت‌های این بخش هیچ سندی در دفتر روزنامه، ترازنامه یا سود و زیان ایجاد نمی‌کنند؛ فاکتور خرید نخ را طبق روال در بخش فاکتورها ثبت کنید و کنترل وزن نخ و طاقه بافندگان را مستقل اینجا مدیریت نمایید.
          </span>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white border border-[#E5E5DF] rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#5C5C57] font-medium">
            <span>کل نخ تحویلی به بافندگان</span>
            <Scale className="w-4 h-4 text-[#0F5C52]" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-[#171717] tabular-nums">
            {formatKg(totals.yarnOutKg)} <span className="text-xs font-medium text-[#8A8A82]">کیلوگرم</span>
          </div>
          <div className="text-[10.5px] text-[#8A8A82] mt-0.5 tabular-nums">
            {toPersianDigits(store.weavers.filter((w) => w.isActive).length)} بافنده فعال
          </div>
        </div>

        <div className="bg-white border border-[#E5E5DF] rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#5C5C57] font-medium">
            <span>کل پارچه دریافتی</span>
            <PackageCheck className="w-4 h-4 text-[#1D4ED8]" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-[#1D4ED8] tabular-nums">
            {toPersianDigits(totals.rollsIn)} <span className="text-xs font-medium">طاقه</span>
          </div>
          <div className="text-[10.5px] text-[#5C5C57] mt-0.5 tabular-nums">
            وزن خالص: <strong>{formatKg(totals.fabricInKg)}</strong> کیلوگرم
          </div>
        </div>

        <div className="bg-white border border-[#E5E5DF] rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#5C5C57] font-medium">
            <span>کل ضایعات محاسبه‌شده</span>
            <Percent className="w-4 h-4 text-[#B45309]" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-[#B45309] tabular-nums">
            {formatKg(totals.wasteKg)} <span className="text-xs font-medium">کیلوگرم</span>
          </div>
          <div className="text-[10.5px] text-[#5C5C57] mt-0.5 tabular-nums">
            کل نخ مصرفی با ضایعات: <strong>{formatKg(totals.consumedYarnKg)}</strong> کیلو
          </div>
        </div>

        <div className="bg-[#ECF5F3] border border-[#B8DCD4] rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#0F5C52] font-bold">
            <span>مانده کل نخ نزد بافندگان</span>
            <Layers className="w-4 h-4 text-[#0F5C52]" />
          </div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold text-[#0F5C52] tabular-nums">
            {formatKg(totals.remainingYarnKg)} <span className="text-xs font-semibold">کیلوگرم</span>
          </div>
          <div className="text-[10.5px] text-[#0F5C52]/80 mt-0.5 tabular-nums">
            برگشت نخ سالم: {formatKg(totals.yarnReturnKg)} کیلوگرم
          </div>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-1.5 bg-white border border-[#E5E5DF] rounded-xl p-1 w-fit no-print">
        {[
          { id: 'balances' as const, label: 'گزارش مانده بافندگان', count: weaverBalances.length },
          { id: 'ledger' as const, label: 'کاردکس تحویل نخ و دریافت پارچه', count: store.transactions.length },
          { id: 'weavers' as const, label: 'لیست بافندگان', count: store.weavers.length },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
              subTab === tab.id
                ? 'bg-[#0F5C52] text-white'
                : 'text-[#5C5C57] hover:bg-[#F4F4F0] hover:text-[#171717]'
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`text-[10px] px-1.5 py-0.2 rounded tabular-nums ${
                subTab === tab.id ? 'bg-white/20 text-white' : 'bg-[#EFEFEA] text-[#5C5C57]'
              }`}
            >
              {toPersianDigits(tab.count)}
            </span>
          </button>
        ))}
      </div>

      {/* TAB 1: WEAVER BALANCE REPORT */}
      {subTab === 'balances' && (
        <div className="space-y-3">
          <div className="bg-white border border-[#E5E5DF] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFEFEA] flex items-center justify-between">
              <div className="font-bold text-xs sm:text-sm text-[#171717]">
                تراز تفکیکی مانده نخ نزد هر بافنده ({settings.companyName})
              </div>
              <span className="text-[11px] text-[#8A8A82]">
                فرمول: مانده نخ = نخ تحویلی − (وزن پارچه + ضایعات) − نخ برگشتی
              </span>
            </div>

            {weaverBalances.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2.5">
                <Layers className="w-10 h-10 text-[#C8C8BE] mx-auto" />
                <div className="text-sm font-bold text-[#262624]">هنوز بافنده‌ای تعریف نشده است</div>
                <p className="text-xs text-[#6B6B63] max-w-md mx-auto">
                  ابتدا نام بافندگان و درصد ضایعات پیش‌فرض هرکدام را تعریف کنید، سپس تحویل نخ و دریافت طاقه‌های پارچه را ثبت نمایید.
                </p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openWeaverModal()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F5C52] hover:bg-[#0B463E] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>تعریف اولین بافنده</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#FBFBF9] text-[#5C5C57] border-b border-[#EFEFEA] font-semibold">
                      <tr>
                        <th className="py-2.5 px-3">بافنده / کارگاه</th>
                        <th className="py-2.5 px-3 text-center">ضایعات پیش‌فرض</th>
                        <th className="py-2.5 px-3 text-left">نخ تحویلی (کیلو)</th>
                        <th className="py-2.5 px-3 text-left">پارچه تحویلی</th>
                        <th className="py-2.5 px-3 text-left">ضایعات کسرشده (کیلو)</th>
                        <th className="py-2.5 px-3 text-left">برگشت نخ (کیلو)</th>
                        <th className="py-2.5 px-3 text-left">مانده نخ نزد بافنده (کیلو)</th>
                        <th className="py-2.5 px-3 text-center no-print">عملیات سریع</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEFEA]">
                      {weaverBalances.map((row) => (
                        <tr key={row.weaver.id} className="hover:bg-[#F9F9F6] transition">
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-[#171717]">{row.weaver.name}</div>
                            <div className="text-[10.5px] text-[#8A8A82]">
                              {row.weaver.code}
                              {row.weaver.workshopName ? ` · ${row.weaver.workshopName}` : ''}
                              {row.lastTxDate ? ` · آخرین عملیات: ${toPersianDigits(row.lastTxDate)}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums">
                            <span className="px-2 py-0.5 rounded-md bg-[#F4F4F0] text-[#3F3F3B] font-semibold">
                              {toPersianDigits(row.weaver.defaultWastePercent)}٪
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-left font-mono font-bold text-[#171717] tabular-nums">
                            {formatKg(row.yarnOutKg)}
                          </td>
                          <td className="py-2.5 px-3 text-left tabular-nums">
                            <div className="font-bold text-[#1D4ED8]">{toPersianDigits(row.rollsIn)} طاقه</div>
                            <div className="text-[10.5px] text-[#6B6B63] font-mono">
                              {formatKg(row.fabricInKg)} کیلو
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-left font-mono text-[#B45309] font-semibold tabular-nums">
                            {formatKg(row.wasteKg)}
                            {row.fabricInKg > 0 && (
                              <span className="text-[10px] text-[#8A8A82] mr-1">
                                ({toPersianDigits(row.effectiveWastePercent)}٪)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-left font-mono text-[#5C5C57] tabular-nums">
                            {formatKg(row.yarnReturnKg)}
                          </td>
                          <td className="py-2.5 px-3 text-left font-mono font-extrabold text-sm tabular-nums">
                            <span
                              className={
                                row.remainingYarnKg > 0.001
                                  ? 'text-[#0F5C52]'
                                  : row.remainingYarnKg < -0.001
                                  ? 'text-[#B91C1C]'
                                  : 'text-[#6B6B63]'
                              }
                            >
                              {formatKg(row.remainingYarnKg)}
                            </span>
                            <span className="text-[10px] font-normal text-[#8A8A82] mr-1">کیلو</span>
                          </td>
                          <td className="py-2.5 px-3 text-center no-print">
                            <div className="flex items-center justify-center gap-1">
                              {canEdit && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openTxModal('yarn_out', row.weaver.id)}
                                    className="px-2 py-1 rounded-lg bg-[#ECF5F3] hover:bg-[#D8EDE8] text-[#0F5C52] font-semibold text-[11px] transition"
                                  >
                                    + نخ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openTxModal('fabric_in', row.weaver.id)}
                                    className="px-2 py-1 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] font-semibold text-[11px] transition"
                                  >
                                    + پارچه
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedWeaverFilter(row.weaver.id);
                                  setSubTab('ledger');
                                }}
                                className="px-2 py-1 rounded-lg bg-[#F4F4F0] hover:bg-[#E8E8E2] text-[#3F3F3B] font-medium text-[11px] transition"
                              >
                                کاردکس
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile & Android Responsive Cards */}
                <div className="md:hidden divide-y divide-[#EFEFEA]">
                  {weaverBalances.map((row) => (
                    <div key={row.weaver.id} className="p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm text-[#171717]">{row.weaver.name}</div>
                          <div className="text-[11px] text-[#8A8A82]">
                            {row.weaver.code} · ضایعات پیش‌فرض {toPersianDigits(row.weaver.defaultWastePercent)}٪
                          </div>
                        </div>
                        <div className="text-left">
                          <div className="text-[10px] text-[#5C5C57]">مانده نخ نزد بافنده</div>
                          <div
                            className={`text-base font-extrabold font-mono tabular-nums ${
                              row.remainingYarnKg > 0.001
                                ? 'text-[#0F5C52]'
                                : row.remainingYarnKg < -0.001
                                ? 'text-[#B91C1C]'
                                : 'text-[#6B6B63]'
                            }`}
                          >
                            {formatKg(row.remainingYarnKg)} کیلو
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 text-[11px] bg-[#F7F7F5] rounded-xl p-2 tabular-nums">
                        <div>
                          <div className="text-[#8A8A82]">نخ تحویلی</div>
                          <div className="font-bold text-[#171717]">{formatKg(row.yarnOutKg)} کیلو</div>
                        </div>
                        <div>
                          <div className="text-[#8A8A82]">پارچه دریافتی</div>
                          <div className="font-bold text-[#1D4ED8]">
                            {toPersianDigits(row.rollsIn)} طاقه ({formatKg(row.fabricInKg)} ک)
                          </div>
                        </div>
                        <div>
                          <div className="text-[#8A8A82]">ضایعات کسرشده</div>
                          <div className="font-bold text-[#B45309]">{formatKg(row.wasteKg)} کیلو</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 no-print">
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openTxModal('yarn_out', row.weaver.id)}
                              className="flex-1 py-2 rounded-xl bg-[#ECF5F3] text-[#0F5C52] font-semibold text-xs"
                            >
                              + تحویل نخ
                            </button>
                            <button
                              type="button"
                              onClick={() => openTxModal('fabric_in', row.weaver.id)}
                              className="flex-1 py-2 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] font-semibold text-xs"
                            >
                              + دریافت پارچه
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedWeaverFilter(row.weaver.id);
                            setSubTab('ledger');
                          }}
                          className="px-3 py-2 rounded-xl bg-[#F4F4F0] text-[#3F3F3B] font-medium text-xs"
                        >
                          کاردکس
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Per-Yarn Type Summary */}
          {yarnTypeBalances.length > 0 && (
            <div className="bg-white border border-[#E5E5DF] rounded-2xl p-3.5 space-y-2.5">
              <div className="font-bold text-xs text-[#171717]">تفکیک مانده بر اساس نوع / نمره نخ</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {yarnTypeBalances.map((yt) => (
                  <div
                    key={yt.yarnType}
                    className="p-2.5 rounded-xl bg-[#FBFBF9] border border-[#E8E8E2] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#171717] truncate">{yt.yarnType}</div>
                      <div className="text-[10.5px] text-[#6B6B63] tabular-nums">
                        تحویلی: {formatKg(yt.yarnOutKg)} · مصرفی: {formatKg(yt.consumedYarnKg)}
                      </div>
                    </div>
                    <div className="text-left shrink-0">
                      <div className="text-[10px] text-[#8A8A82]">مانده</div>
                      <div className="font-extrabold font-mono text-[#0F5C52] tabular-nums">
                        {formatKg(yt.remainingYarnKg)} ک
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CHRONOLOGICAL LEDGER (CARDEX) */}
      {subTab === 'ledger' && (
        <div className="bg-white border border-[#E5E5DF] rounded-2xl overflow-hidden">
          {/* Filter Bar */}
          <div className="p-3 border-b border-[#EFEFEA] bg-[#FBFBF9] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 no-print">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-kb-enter="native"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجوی بافنده، نخ، پارچه، فاکتور..."
                className="ledger-input !pr-8 !py-1.5 text-xs"
              />
            </div>

            <select
              value={selectedWeaverFilter}
              onChange={(e) => setSelectedWeaverFilter(e.target.value)}
              className="ledger-input !py-1.5 text-xs"
            >
              <option value="all">همه بافندگان</option>
              {store.weavers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.code})
                </option>
              ))}
            </select>

            <select
              value={txTypeFilter}
              onChange={(e) => setTxTypeFilter(e.target.value as any)}
              className="ledger-input !py-1.5 text-xs"
            >
              <option value="all">همه عملیات</option>
              <option value="yarn_out">تحویل نخ به بافنده</option>
              <option value="fabric_in">دریافت طاقه پارچه</option>
              <option value="yarn_return">برگشت نخ سالم</option>
            </select>

            <div className="flex items-center gap-1.5">
              <ShamsiDateInput
                value={dateFrom}
                onChange={setDateFrom}
                placeholder="از تاریخ"
                className="ledger-input !py-1.5 text-xs font-mono text-center tabular-nums"
              />
              {dateFrom && (
                <button
                  type="button"
                  onClick={() => setDateFrom('')}
                  className="p-1 text-[#8A8A82] hover:text-[#171717]"
                  title="پاک کردن از تاریخ"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <ShamsiDateInput
                value={dateTo}
                onChange={setDateTo}
                placeholder="تا تاریخ"
                className="ledger-input !py-1.5 text-xs font-mono text-center tabular-nums"
              />
              {dateTo && (
                <button
                  type="button"
                  onClick={() => setDateTo('')}
                  className="p-1 text-[#8A8A82] hover:text-[#171717]"
                  title="پاک کردن تا تاریخ"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#8A8A82]">
              عملیاتی با این فیلتر ثبت نشده است.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#FBFBF9] text-[#5C5C57] border-b border-[#EFEFEA] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">رسید / تاریخ</th>
                    <th className="py-2.5 px-3">نوع عملیات</th>
                    <th className="py-2.5 px-3">بافنده</th>
                    <th className="py-2.5 px-3">نوع نخ / پارچه</th>
                    <th className="py-2.5 px-3 text-left">طاقه / وزن پارچه</th>
                    <th className="py-2.5 px-3 text-left">ضایعات</th>
                    <th className="py-2.5 px-3 text-left">تغییر مانده نخ (کیلو)</th>
                    <th className="py-2.5 px-3">توضیحات / مرجع خرید</th>
                    {canEdit && <th className="py-2.5 px-3 text-center no-print">عملیات</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {filteredTransactions.map((tx) => {
                    const isOut = tx.type === 'yarn_out';
                    const isFabric = tx.type === 'fabric_in';
                    const netDelta = isOut
                      ? tx.yarnWeightKg
                      : isFabric
                      ? -(tx.consumedYarnKg || 0)
                      : -tx.yarnWeightKg;

                    return (
                      <tr key={tx.id} className="hover:bg-[#F9F9F6] transition">
                        <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                          <div className="font-mono font-bold text-[#171717]">
                            #{toPersianDigits(tx.receiptNumber)}
                          </div>
                          <div className="text-[10.5px] text-[#8A8A82] font-mono">
                            {toPersianDigits(tx.date)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              isOut
                                ? 'bg-[#ECF5F3] text-[#0F5C52]'
                                : isFabric
                                ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                            }`}
                          >
                            {isOut ? 'تحویل نخ' : isFabric ? 'دریافت پارچه' : 'برگشت نخ سالم'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#171717] whitespace-nowrap">
                          {tx.weaverName}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[#262624]">{tx.yarnType}</div>
                          {tx.fabricType && (
                            <div className="text-[10.5px] text-[#1D4ED8]">پارچه: {tx.fabricType}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums whitespace-nowrap">
                          {isFabric ? (
                            <>
                              <div className="font-bold text-[#1D4ED8]">
                                {toPersianDigits(tx.rollsCount || 0)} طاقه
                              </div>
                              <div className="text-[10.5px] text-[#6B6B63] font-mono">
                                {formatKg(tx.fabricWeightKg || 0)} کیلو
                              </div>
                            </>
                          ) : (
                            <span className="text-[#A1A19A]">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums whitespace-nowrap">
                          {isFabric ? (
                            <>
                              <div className="font-mono font-semibold text-[#B45309]">
                                {formatKg(tx.wasteWeightKg || 0)} کیلو
                              </div>
                              <div className="text-[10.5px] text-[#8A8A82]">
                                ({toPersianDigits(tx.wastePercent || 0)}٪)
                              </div>
                            </>
                          ) : (
                            <span className="text-[#A1A19A]">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-left font-mono font-extrabold tabular-nums whitespace-nowrap">
                          <span className={netDelta >= 0 ? 'text-[#0F5C52]' : 'text-[#B91C1C]'}>
                            {netDelta >= 0 ? '+' : '−'}
                            {formatKg(Math.abs(netDelta))}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 max-w-[200px]">
                          {tx.purchaseInvoiceRef && (
                            <div className="text-[10.5px] text-[#0F5C52] font-medium flex items-center gap-1">
                              <FileText className="w-3 h-3 shrink-0" />
                              <span className="truncate">{tx.purchaseInvoiceRef}</span>
                            </div>
                          )}
                          {tx.notes && (
                            <div className="text-[11px] text-[#5C5C57] truncate">{tx.notes}</div>
                          )}
                        </td>
                        {canEdit && (
                          <td className="py-2.5 px-3 text-center no-print whitespace-nowrap">
                            {deleteConfirmId === tx.id ? (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTx(tx.id)}
                                  className="px-2 py-1 rounded bg-[#B91C1C] text-white text-[10.5px] font-semibold"
                                >
                                  حذف شود
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmId(null)}
                                  className="px-2 py-1 rounded bg-[#EFEFEA] text-[#3F3F3B] text-[10.5px]"
                                >
                                  لغو
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openTxModal(tx.type, tx.weaverId, tx)}
                                  className="p-1.5 rounded-lg text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] transition"
                                  title="ویرایش"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmId(tx.id)}
                                  className="p-1.5 rounded-lg text-[#5C5C57] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition"
                                  title="حذف"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: WEAVERS DIRECTORY */}
      {subTab === 'weavers' && (
        <div className="bg-white border border-[#E5E5DF] rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-[#171717]">
              <Users className="w-4 h-4 text-[#0F5C52]" />
              <span>لیست بافندگان و کارگاه‌های بافندگی</span>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => openWeaverModal()}
                className="px-3 py-1.5 rounded-xl bg-[#0F5C52] hover:bg-[#0B463E] text-white text-xs font-semibold flex items-center gap-1 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>افزودن بافنده</span>
              </button>
            )}
          </div>

          {store.weavers.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8A8A82]">
              هنوز هیچ بافنده‌ای ثبت نشده است.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {store.weavers.map((w) => {
                const bal = weaverBalances.find((b) => b.weaver.id === w.id);
                return (
                  <div
                    key={w.id}
                    className={`p-3.5 rounded-xl border transition space-y-2 ${
                      w.isActive
                        ? 'bg-[#FCFCFA] border-[#E5E5DF]'
                        : 'bg-[#F4F4F0] border-[#E5E5DF] opacity-70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-[#171717] flex items-center gap-1.5">
                          <span>{w.name}</span>
                          {!w.isActive && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-200 text-neutral-600">
                              غیرفعال
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#6B6B63]">
                          {w.code}
                          {w.workshopName ? ` · ${w.workshopName}` : ''}
                          {w.phone ? ` · ${toPersianDigits(w.phone)}` : ''}
                        </div>
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openWeaverModal(w)}
                            className="p-1.5 rounded-lg text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3]"
                            title="ویرایش بافنده"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWeaver(w.id)}
                            className="p-1.5 rounded-lg text-[#5C5C57] hover:text-[#B91C1C] hover:bg-[#FEF2F2]"
                            title={bal && bal.txCount > 0 ? 'تغییر وضعیت فعال/غیرفعال' : 'حذف بافنده'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-xs pt-2 border-t border-[#EFEFEA] tabular-nums">
                      <span className="text-[#5C5C57]">
                        ضایعات پیش‌فرض: <strong>{toPersianDigits(w.defaultWastePercent)}٪</strong>
                      </span>
                      <span className="font-bold text-[#0F5C52] font-mono">
                        مانده: {formatKg(bal?.remainingYarnKg || 0)} کیلو
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: ADD / EDIT WEAVER */}
      {isWeaverModalOpen && (
        <div
          data-kb-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-neutral-950/45 backdrop-blur-[2px]"
        >
          <div onClick={() => setIsWeaverModalOpen(false)} className="absolute inset-0" />
          <div className="relative z-10 w-full max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[#E5E5DF] overflow-hidden pb-safe sm:pb-0">
            <div className="px-5 py-3.5 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#171717]">
                {editingWeaver ? 'ویرایش مشخصات بافنده' : 'تعریف بافنده جدید'}
              </h3>
              <button
                type="button"
                data-kb-close="true"
                onClick={() => setIsWeaverModalOpen(false)}
                className="p-1.5 rounded-lg text-[#5C5C57] hover:bg-[#EFEFEA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveWeaver} className="p-5 space-y-3.5 text-xs">
              {wvError && (
                <div className="p-2.5 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{wvError}</span>
                </div>
              )}

              <div>
                <label className="ledger-label">نام بافنده / مسئول کارگاه *</label>
                <input
                  type="text"
                  value={wvName}
                  onChange={(e) => setWvName(e.target.value)}
                  placeholder="مثلاً: استاد رضایی — بافندگی سپهر"
                  className="ledger-input"
                  autoFocus
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="ledger-label">نام کارگاه (اختیاری)</label>
                  <input
                    type="text"
                    value={wvWorkshop}
                    onChange={(e) => setWvWorkshop(e.target.value)}
                    placeholder="مثلاً: کارگاه گردباف یزد"
                    className="ledger-input"
                  />
                </div>
                <div>
                  <label className="ledger-label">شماره تماس (اختیاری)</label>
                  <input
                    type="text"
                    dir="ltr"
                    data-kb-numpad="off"
                    value={wvPhone}
                    onChange={(e) => setWvPhone(e.target.value)}
                    placeholder="0912..."
                    className="ledger-input font-mono text-left"
                  />
                </div>
              </div>

              <div>
                <label className="ledger-label">درصد ضایعات پیش‌فرض بافت (%) *</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="50"
                  dir="ltr"
                  data-kb-thousands="off"
                  value={wvDefaultWaste}
                  onChange={(e) => setWvDefaultWaste(e.target.value)}
                  className="ledger-input font-mono font-bold text-left"
                  required
                />
                <p className="ledger-hint">
                  هنگام تحویل گرفتن پارچه به‌صورت پیش‌فرض اعمال می‌شود و در هر رسید قابل تغییر است.
                </p>
              </div>

              <div>
                <label className="ledger-label">توضیحات</label>
                <input
                  type="text"
                  value={wvNotes}
                  onChange={(e) => setWvNotes(e.target.value)}
                  placeholder="نوع دستگاه بافت یا یادداشت مدیریتی..."
                  className="ledger-input"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EFEFEA]">
                <button
                  type="button"
                  onClick={() => setIsWeaverModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#E5E5DF] text-[#5C5C57] font-semibold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#0F5C52] hover:bg-[#0B463E] text-white font-semibold"
                >
                  {editingWeaver ? 'ذخیره تغییرات' : 'ثبت بافنده'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: TRANSACTION ENTRY (YARN OUT / FABRIC IN / YARN RETURN) */}
      {txModalType && (
        <div
          data-kb-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-neutral-950/45 backdrop-blur-[2px]"
        >
          <div onClick={() => setTxModalType(null)} className="absolute inset-0" />
          <div className="relative z-10 w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[#E5E5DF] max-h-[92dvh] flex flex-col overflow-hidden pb-safe sm:pb-0">
            <div className="px-5 py-3.5 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-sm text-[#171717]">
                  {editingTx ? 'ویرایش ' : ''}
                  {txModalType === 'yarn_out'
                    ? 'ثبت تحویل نخ به بافنده'
                    : txModalType === 'fabric_in'
                    ? 'ثبت تحویل گرفتن طاقه پارچه و محاسبه ضایعات'
                    : 'ثبت برگشت نخ سالم از بافنده'}
                </h3>
                <p className="text-[11px] text-[#6B6B63]">
                  فقط روی گزارش مانده نخ بافنده اثر می‌گذارد (بدون ثبت در حسابداری و سود و زیان)
                </p>
              </div>
              <button
                type="button"
                data-kb-close="true"
                onClick={() => setTxModalType(null)}
                className="p-1.5 rounded-lg text-[#5C5C57] hover:bg-[#EFEFEA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTx} className="p-5 space-y-3.5 overflow-y-auto flex-1 text-xs">
              {formError && (
                <div className="p-2.5 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {store.weavers.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#FEF3C7] text-[#92400E] space-y-2">
                  <div className="font-bold">ابتدا باید حداقل یک بافنده تعریف کنید.</div>
                  <button
                    type="button"
                    onClick={() => {
                      setTxModalType(null);
                      openWeaverModal();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#92400E] text-white font-semibold"
                  >
                    + تعریف بافنده جدید
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="ledger-label">انتخاب بافنده *</label>
                      <select
                        value={formWeaverId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setFormWeaverId(nextId);
                          const w = store.weavers.find((x) => x.id === nextId);
                          if (w && txModalType === 'fabric_in' && !editingTx) {
                            setFormWastePercent(String(w.defaultWastePercent ?? 3));
                          }
                        }}
                        className="ledger-input"
                        required
                      >
                        {store.weavers.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name} ({w.code})
                          </option>
                        ))}
                      </select>
                      <div className="text-[10.5px] text-[#0F5C52] mt-1 tabular-nums">
                        مانده فعلی نخ نزد این بافنده: <strong>{formatKg(currentWeaverBalanceForModal)}</strong> کیلوگرم
                      </div>
                    </div>

                    <div>
                      <label className="ledger-label">تاریخ (شمسی) *</label>
                      <ShamsiDateInput
                        value={formDate}
                        onChange={setFormDate}
                        className="ledger-input font-mono text-center tabular-nums"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="ledger-label">نوع / نمره نخ *</label>
                    <input
                      type="text"
                      list="known-yarn-types-list"
                      value={formYarnType}
                      onChange={(e) => setFormYarnType(e.target.value)}
                      placeholder="مثلاً: نخ پنبه ۳۰/۱، پلی‌استر ۱۵۰، ویسکوز..."
                      className="ledger-input"
                      required
                    />
                    <datalist id="known-yarn-types-list">
                      {knownYarnTypes.map((yt) => (
                        <option key={yt} value={yt} />
                      ))}
                    </datalist>
                  </div>

                  {txModalType === 'yarn_out' || txModalType === 'yarn_return' ? (
                    <>
                      <div>
                        <label className="ledger-label">
                          {txModalType === 'yarn_out'
                            ? 'وزن نخ تحویلی به بافنده (کیلوگرم) *'
                            : 'وزن نخ سالم برگشتی از بافنده (کیلوگرم) *'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          dir="ltr"
                          data-kb-thousands="off"
                          value={formYarnWeight}
                          onChange={(e) => setFormYarnWeight(e.target.value)}
                          placeholder="مثلاً: 450.5"
                          className="ledger-input text-base font-mono font-bold text-left tabular-nums"
                          autoFocus
                          required
                        />
                      </div>

                      {txModalType === 'yarn_out' && purchaseInvoices.length > 0 && (
                        <div>
                          <label className="ledger-label">
                            مرجع فاکتور خرید نخ (اختیاری — فقط جهت اطلاع)
                          </label>
                          <select
                            value={formInvoiceRef}
                            onChange={(e) => setFormInvoiceRef(e.target.value)}
                            className="ledger-input"
                          >
                            <option value="">— بدون اتصال به فاکتور خرید —</option>
                            {purchaseInvoices.map((inv) => {
                              const refLabel = `فاکتور خرید #${inv.invoiceNumber} (${inv.contactName || 'فروشنده'} - ${inv.date})`;
                              return (
                                <option key={inv.id} value={refLabel}>
                                  {refLabel}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="ledger-label">نوع / کد پارچه تحویلی</label>
                        <input
                          type="text"
                          value={formFabricType}
                          onChange={(e) => setFormFabricType(e.target.value)}
                          placeholder="مثلاً: دورس سه‌نخ خام، یک‌رو پنبه، ملانژ..."
                          className="ledger-input"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="ledger-label">تعداد طاقه *</label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            dir="ltr"
                            data-kb-thousands="off"
                            value={formRollsCount}
                            onChange={(e) => setFormRollsCount(e.target.value)}
                            placeholder="مثلاً: 12"
                            className="ledger-input font-mono font-bold text-left tabular-nums"
                            autoFocus
                            required
                          />
                        </div>

                        <div>
                          <label className="ledger-label">وزن کل پارچه (کیلو) *</label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            dir="ltr"
                            data-kb-thousands="off"
                            value={formFabricWeight}
                            onChange={(e) => setFormFabricWeight(e.target.value)}
                            placeholder="مثلاً: 240"
                            className="ledger-input font-mono font-bold text-left tabular-nums"
                            required
                          />
                        </div>

                        <div>
                          <label className="ledger-label">درصد ضایعات (%) *</label>
                          <input
                            type="number"
                            min="0"
                            max="50"
                            step="0.1"
                            dir="ltr"
                            data-kb-thousands="off"
                            value={formWastePercent}
                            onChange={(e) => setFormWastePercent(e.target.value)}
                            placeholder="3"
                            className="ledger-input font-mono font-bold text-left text-[#B45309] tabular-nums"
                            required
                          />
                        </div>
                      </div>

                      {/* Live Waste & Remaining Yarn Breakdown */}
                      <div className="p-3.5 rounded-xl bg-[#ECF5F3] border border-[#B8DCD4] space-y-1.5 text-xs">
                        <div className="flex items-center gap-1.5 font-bold text-[#0F5C52]">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>محاسبه زنده ضایعات و کسر از مانده نخ بافنده:</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums">
                          <div className="bg-white/80 rounded-lg p-2">
                            <div className="text-[10px] text-[#6B6B63]">وزن خالص پارچه</div>
                            <div className="font-mono font-bold text-[#171717]">
                              {formatKg(parseFloat(formFabricWeight) || 0)} کیلو
                            </div>
                          </div>
                          <div className="bg-white/80 rounded-lg p-2">
                            <div className="text-[10px] text-[#B45309]">
                              + ضایعات ({toPersianDigits(formWastePercent || '0')}٪)
                            </div>
                            <div className="font-mono font-bold text-[#B45309]">
                              {formatKg(liveFabricCalc.wasteWeightKg)} کیلو
                            </div>
                          </div>
                          <div className="bg-white rounded-lg p-2 border border-[#0F5C52]/30">
                            <div className="text-[10px] text-[#0F5C52]">= نخ کسرشده کل</div>
                            <div className="font-mono font-extrabold text-[#0F5C52]">
                              {formatKg(liveFabricCalc.consumedYarnKg)} کیلو
                            </div>
                          </div>
                        </div>
                        {!editingTx && (
                          <div className="text-[11px] text-[#0F5C52] pt-1 tabular-nums">
                            مانده پیش‌بینی‌شده نخ نزد این بافنده پس از ثبت:{' '}
                            <strong className="font-mono">
                              {formatKg(
                                roundWeightKg(currentWeaverBalanceForModal - liveFabricCalc.consumedYarnKg)
                              )}{' '}
                              کیلوگرم
                            </strong>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  <div>
                    <label className="ledger-label">توضیحات / شماره بیجک کارگاه</label>
                    <input
                      type="text"
                      value={formNotes}
                      onChange={(e) => setFormNotes(e.target.value)}
                      placeholder="شماره پارت، نام راننده یا یادداشت مدیریتی..."
                      className="ledger-input"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EFEFEA]">
                    <button
                      type="button"
                      onClick={() => setTxModalType(null)}
                      className="px-4 py-2 rounded-xl border border-[#E5E5DF] text-[#5C5C57] font-semibold"
                    >
                      انصراف
                    </button>
                    <button
                      type="submit"
                      className={`px-5 py-2 rounded-xl text-white font-semibold ${
                        txModalType === 'fabric_in'
                          ? 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                          : 'bg-[#0F5C52] hover:bg-[#0B463E]'
                      }`}
                    >
                      {editingTx ? 'ذخیره تغییرات' : 'ثبت در گزارش بافندگی'}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
