import React, { useMemo, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { useAuth } from '../../context/AuthContext';
import type { FabricLabel } from '../../types/accounting';
import {
  buildWarehouseTree,
  flattenWarehouseTree,
  getDescendantWarehouseIds,
  getWarehouseFullPath,
} from '../../utils/warehouseUtils';
import { formatCurrency, getCurrentShamsiDate } from '../../utils/dateUtils';
import { ShamsiDateInput } from '../common/ShamsiDateInput';
import { InlineQrScannerBox, type QrScanFeedback } from './InlineQrScannerBox';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface WarehouseStocktakingViewProps {
  selectedWarehouseId?: string | null;
  compact?: boolean;
  onFinalized?: () => void;
}

type ReconciliationTab = 'summary' | 'missing' | 'matched' | 'anomalies';

export const WarehouseStocktakingView: React.FC<WarehouseStocktakingViewProps> = ({
  selectedWarehouseId = null,
  compact = false,
  onFinalized,
}) => {
  const { currentUser } = useAuth();
  const {
    warehouses,
    products,
    fabricLabels,
    settings,
    performLabelStocktaking,
  } = useAccounting();

  const treeNodes = useMemo(
    () => buildWarehouseTree(warehouses, fabricLabels),
    [warehouses, fabricLabels]
  );
  const flatWarehouses = useMemo(() => flattenWarehouseTree(treeNodes), [treeNodes]);

  const [targetWarehouseId, setTargetWarehouseId] = useState<string>(
    selectedWarehouseId || warehouses[0]?.id || 'all'
  );
  const [date, setDate] = useState<string>(getCurrentShamsiDate());
  const [notes, setNotes] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ReconciliationTab>('summary');

  // IDs of fabric labels scanned physically during this session
  const [scannedIds, setScannedIds] = useState<string[]>([]);
  // Unknown QR codes scanned that do not exist in the system at all
  const [unknownCodes, setUnknownCodes] = useState<string[]>([]);

  // Explicit opt-in selections for reconciliation actions on finalize
  const [writeOffMissingIds, setWriteOffMissingIds] = useState<string[]>([]);
  const [moveMisplacedIds, setMoveMisplacedIds] = useState<string[]>([]);
  const [restoreDispatchedIds, setRestoreDispatchedIds] = useState<string[]>([]);

  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);

  const showToast = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), 6000);
  };

  const allowedWarehouseIds = useMemo(() => {
    if (!targetWarehouseId || targetWarehouseId === 'all') return null;
    return new Set(getDescendantWarehouseIds(targetWarehouseId, warehouses));
  }, [targetWarehouseId, warehouses]);

  const targetWarehouseLabel = useMemo(() => {
    if (!targetWarehouseId || targetWarehouseId === 'all') return 'همه انبارها و زیرانبارها';
    return getWarehouseFullPath(targetWarehouseId, warehouses) || 'انبار انتخابی';
  }, [targetWarehouseId, warehouses]);

  // Expected in_stock labels in the chosen warehouse scope
  const expectedLabels = useMemo(() => {
    return fabricLabels.filter((l) => {
      if (l.status !== 'in_stock') return false;
      if (allowedWarehouseIds && !allowedWarehouseIds.has(l.warehouseId)) return false;
      return true;
    });
  }, [fabricLabels, allowedWarehouseIds]);

  const expectedIdSet = useMemo(() => new Set(expectedLabels.map((l) => l.id)), [expectedLabels]);
  const scannedIdSet = useMemo(() => new Set(scannedIds), [scannedIds]);

  // 4-Way Reconciliation Buckets
  const reconciliation = useMemo(() => {
    const labelById = new Map<string, FabricLabel>(fabricLabels.map((l) => [l.id, l]));

    const matched: FabricLabel[] = [];
    const misplaced: FabricLabel[] = [];
    const restoredCandidates: FabricLabel[] = [];

    scannedIds.forEach((id) => {
      const lbl = labelById.get(id);
      if (!lbl) return;
      if (expectedIdSet.has(lbl.id)) {
        matched.push(lbl);
      } else if (lbl.status === 'in_stock') {
        misplaced.push(lbl);
      } else if (lbl.status === 'dispatched' || lbl.status === 'adjusted_out') {
        restoredCandidates.push(lbl);
      }
    });

    const missing = expectedLabels.filter((l) => !scannedIdSet.has(l.id));

    const sumKg = (arr: FabricLabel[]) =>
      Number(arr.reduce((s, l) => s + (Number(l.weightKg) || 0), 0).toFixed(2));

    // Product-level summary comparing expected vs physically scanned (matched + misplaced + restored)
    const prodMap = new Map<
      string,
      {
        productId: string;
        productTitle: string;
        productCode: string;
        unitCost: number;
        expectedCount: number;
        expectedKg: number;
        scannedCount: number;
        scannedKg: number;
        missingCount: number;
        missingKg: number;
        extraCount: number;
        extraKg: number;
      }
    >();

    const ensureProd = (lbl: FabricLabel) => {
      let row = prodMap.get(lbl.productId);
      if (!row) {
        const prod = products.find((p) => p.id === lbl.productId);
        row = {
          productId: lbl.productId,
          productTitle: lbl.productTitle || prod?.title || 'کالا',
          productCode: lbl.productCode || prod?.code || '-',
          unitCost: prod?.buyPrice || 0,
          expectedCount: 0,
          expectedKg: 0,
          scannedCount: 0,
          scannedKg: 0,
          missingCount: 0,
          missingKg: 0,
          extraCount: 0,
          extraKg: 0,
        };
        prodMap.set(lbl.productId, row);
      }
      return row;
    };

    expectedLabels.forEach((l) => {
      const r = ensureProd(l);
      r.expectedCount += 1;
      r.expectedKg = Number((r.expectedKg + (Number(l.weightKg) || 0)).toFixed(2));
    });

    matched.forEach((l) => {
      const r = ensureProd(l);
      r.scannedCount += 1;
      r.scannedKg = Number((r.scannedKg + (Number(l.weightKg) || 0)).toFixed(2));
    });

    missing.forEach((l) => {
      const r = ensureProd(l);
      r.missingCount += 1;
      r.missingKg = Number((r.missingKg + (Number(l.weightKg) || 0)).toFixed(2));
    });

    [...misplaced, ...restoredCandidates].forEach((l) => {
      const r = ensureProd(l);
      r.scannedCount += 1;
      r.scannedKg = Number((r.scannedKg + (Number(l.weightKg) || 0)).toFixed(2));
      r.extraCount += 1;
      r.extraKg = Number((r.extraKg + (Number(l.weightKg) || 0)).toFixed(2));
    });

    return {
      expectedCount: expectedLabels.length,
      expectedKg: sumKg(expectedLabels),
      matched,
      matchedKg: sumKg(matched),
      missing,
      missingKg: sumKg(missing),
      misplaced,
      misplacedKg: sumKg(misplaced),
      restoredCandidates,
      restoredKg: sumKg(restoredCandidates),
      productRows: Array.from(prodMap.values()).sort((a, b) =>
        a.productTitle.localeCompare(b.productTitle, 'fa')
      ),
    };
  }, [fabricLabels, expectedLabels, expectedIdSet, scannedIds, scannedIdSet, products]);

  const handleScanCode = (rawCode: string): QrScanFeedback => {
    const clean = rawCode.trim();
    const lbl = fabricLabels.find(
      (l) => l.qrCode.trim().toLowerCase() === clean.toLowerCase()
    );

    if (!lbl) {
      setUnknownCodes((prev) =>
        prev.some((c) => c.toLowerCase() === clean.toLowerCase()) ? prev : [clean, ...prev]
      );
      return {
        type: 'error',
        text: `کد «${clean}» در سیستم ثبت نشده است (به لیست کدهای ناشناخته اضافه شد).`,
      };
    }

    if (scannedIdSet.has(lbl.id)) {
      return {
        type: 'warning',
        text: `لیبل ${lbl.qrCode} (${lbl.productTitle} — ${Number(lbl.weightKg).toFixed(2)} kg) قبلاً در این جلسه اسکن شده است.`,
      };
    }

    setScannedIds((prev) => [lbl.id, ...prev]);

    // Case 1: Expected in this warehouse
    if (expectedIdSet.has(lbl.id)) {
      // Remove from write-off if previously checked
      setWriteOffMissingIds((prev) => prev.filter((id) => id !== lbl.id));
      return {
        type: 'success',
        text: `تایید موجودی: ${lbl.qrCode} · ${lbl.productTitle} (${lbl.colorName}) — ${Number(lbl.weightKg).toFixed(2)} kg`,
      };
    }

    // Case 2: In stock in ANOTHER warehouse (Misplaced)
    if (lbl.status === 'in_stock') {
      if (targetWarehouseId !== 'all') {
        setMoveMisplacedIds((prev) => (prev.includes(lbl.id) ? prev : [...prev, lbl.id]));
      }
      return {
        type: 'warning',
        text: `لیبل جابجاشده: ${lbl.qrCode} در سیستم داخل «${lbl.warehousePath || 'انبار دیگر'}» است — برای انتقال خودکار به «${targetWarehouseLabel}» علامت خورد.`,
      };
    }

    // Case 3: Previously dispatched or adjusted_out -> physically found on shelf!
    if (lbl.status === 'dispatched' || lbl.status === 'adjusted_out') {
      setRestoreDispatchedIds((prev) => (prev.includes(lbl.id) ? prev : [...prev, lbl.id]));
      return {
        type: 'warning',
        text: `مازاد / بازگشتی: لیبل ${lbl.qrCode} قبلاً با وضعیت «${lbl.status === 'dispatched' ? 'خارج‌شده' : 'کسری انبارگردانی'}» ثبت شده بود — برای بازیابی به موجودی علامت خورد.`,
      };
    }

    return {
      type: 'warning',
      text: `لیبل ${lbl.qrCode} در وضعیت «رزرو حواله» قرار دارد و ثبت شد.`,
    };
  };

  const handleUnscanLabel = (labelId: string) => {
    setScannedIds((prev) => prev.filter((id) => id !== labelId));
    setMoveMisplacedIds((prev) => prev.filter((id) => id !== labelId));
    setRestoreDispatchedIds((prev) => prev.filter((id) => id !== labelId));
  };

  const handleQuickMarkExpectedFound = (lbl: FabricLabel) => {
    if (scannedIdSet.has(lbl.id)) return;
    setScannedIds((prev) => [lbl.id, ...prev]);
    setWriteOffMissingIds((prev) => prev.filter((id) => id !== lbl.id));
  };

  const handleResetSession = () => {
    setScannedIds([]);
    setUnknownCodes([]);
    setWriteOffMissingIds([]);
    setMoveMisplacedIds([]);
    setRestoreDispatchedIds([]);
    setNotice(null);
  };

  const handleWarehouseChange = (whId: string) => {
    setTargetWarehouseId(whId);
    handleResetSession();
  };

  const selectedActionsCount =
    writeOffMissingIds.filter((id) => reconciliation.missing.some((m) => m.id === id)).length +
    moveMisplacedIds.filter((id) => reconciliation.misplaced.some((m) => m.id === id)).length +
    restoreDispatchedIds.filter((id) =>
      reconciliation.restoredCandidates.some((m) => m.id === id)
    ).length;

  const handleFinalizeStocktaking = () => {
    const activeWriteOff = writeOffMissingIds.filter((id) =>
      reconciliation.missing.some((m) => m.id === id)
    );
    const activeMove = moveMisplacedIds.filter((id) =>
      reconciliation.misplaced.some((m) => m.id === id)
    );
    const activeRestore = restoreDispatchedIds.filter((id) =>
      reconciliation.restoredCandidates.some((m) => m.id === id)
    );

    if (activeWriteOff.length === 0 && activeMove.length === 0 && activeRestore.length === 0) {
      showToast(
        'error',
        'برای اعمال تعدیل، حداقل یک ردیف از «کسری (اسکن‌نشده)»، «جابجاشده» یا «بازگشتی» را تیک بزنید؛ یا اگر همه چیز منطبق است صورتجلسه را چاپ کنید.'
      );
      return;
    }

    const res = performLabelStocktaking({
      warehouseId: targetWarehouseId,
      date: date || getCurrentShamsiDate(),
      notes: notes.trim() || undefined,
      operatorName: currentUser?.fullName || currentUser?.username,
      missingLabelIdsToWriteOff: activeWriteOff,
      misplacedLabelIdsToMove: activeMove,
      dispatchedLabelIdsToRestore: activeRestore,
    });

    if (!res.success) {
      showToast('error', res.message);
      return;
    }

    showToast('success', res.message);
    setWriteOffMissingIds([]);
    setMoveMisplacedIds([]);
    setRestoreDispatchedIds([]);
    if (onFinalized) onFinalized();
  };

  const filterLabel = (lbl: FabricLabel) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const hay = `${lbl.qrCode} ${lbl.productTitle} ${lbl.colorName} ${lbl.lotNumber || ''} ${lbl.warehousePath || ''}`.toLowerCase();
    return hay.includes(q);
  };

  const filteredMissing = reconciliation.missing.filter(filterLabel);
  const filteredMatched = reconciliation.matched.filter(filterLabel);
  const filteredMisplaced = reconciliation.misplaced.filter(filterLabel);
  const filteredRestored = reconciliation.restoredCandidates.filter(filterLabel);

  const progressPct =
    reconciliation.expectedCount > 0
      ? Math.min(100, Math.round((reconciliation.matched.length / reconciliation.expectedCount) * 100))
      : 0;

  return (
    <div className="space-y-3">
      {/* Header & Session Controls */}
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-[#171717] text-sm sm:text-base flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#0F5C52]" />
              <span>انبارگردانی هوشمند با اسکن لیبل QR</span>
            </h3>
            <p className="text-[11px] text-[#5C5C57] mt-0.5">
              اسکن فیزیکی طاقه و کامپکت با دوربین یا بارکدخوان، کشف خودکار کسری/مازاد/جابجایی انبار و صدور سند تعدیل
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowPrintModal(true)}
              className="px-3 py-1.5 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#D4D4CC] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Printer className="w-3.5 h-3.5 text-[#0F5C52]" />
              <span>چاپ صورتجلسه</span>
            </button>
            {scannedIds.length > 0 && (
              <button
                type="button"
                onClick={handleResetSession}
                className="px-2.5 py-1.5 bg-[#F2F2EE] hover:bg-[#E5E5DF] text-[#5C5C57] rounded-lg text-xs font-semibold flex items-center gap-1 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>شروع مجدد</span>
              </button>
            )}
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0F5C52]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Compact Session Configuration Bar */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div>
          <label className="ledger-label">انبار / زیرانبار هدف انبارگردانی</label>
          <select
            value={targetWarehouseId}
            onChange={(e) => handleWarehouseChange(e.target.value)}
            className="ledger-input font-semibold"
          >
            <option value="all">همه انبارها و زیرانبارها (شمارش کل مجموعه)</option>
            {flatWarehouses.map((n) => (
              <option key={n.warehouse.id} value={n.warehouse.id}>
                {'— '.repeat(n.depth)}
                {n.warehouse.name} ({n.warehouse.code})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="ledger-label">تاریخ انبارگردانی</label>
          <ShamsiDateInput
            value={date}
            onChange={setDate}
            className="ledger-input font-mono text-center font-bold"
          />
        </div>

        <div>
          <label className="ledger-label">شرح / نام شمارش‌کننده</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="مثلاً شمارش پایان فصل سالن ۱..."
            className="ledger-input"
          />
        </div>
      </div>

      {/* Live QR Scanner Box (Camera + Barcode Gun) */}
      <InlineQrScannerBox
        accent="blue"
        title="اسکن پیوسته لیبل‌های موجود در قفسه / سالن"
        subtitle={`انبار انتخابی: ${targetWarehouseLabel} — هر لیبل را اسکن کنید تا وضعیت مطابقت، جابجایی یا بازگشتی آن لحظه‌ای مشخص شود.`}
        onScanCode={handleScanCode}
        extraRight={
          <div className="flex items-center gap-1.5">
            <span className="px-2.5 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-black font-mono">
              {reconciliation.matched.length} / {reconciliation.expectedCount} ({progressPct}%)
            </span>
          </div>
        }
      />

      {/* 4 Compact Live Reconciliation KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white rounded-xl border border-[#E5E5DF] divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#EFEFEA]">
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#5C5C57]">انتظاری سیستم در این انبار</div>
          <div className="text-sm font-black font-mono tabular-nums text-[#171717] mt-0.5">
            {reconciliation.expectedCount} لیبل{' '}
            <span className="text-[11px] font-semibold text-[#5C5C57]">
              ({reconciliation.expectedKg.toFixed(2)} kg)
            </span>
          </div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#5C5C57]">تاییدشده (اسکن فیزیکی)</div>
          <div className="text-sm font-black font-mono tabular-nums text-[#15803D] mt-0.5">
            {reconciliation.matched.length} لیبل{' '}
            <span className="text-[11px] font-semibold">
              ({reconciliation.matchedKg.toFixed(2)} kg)
            </span>
          </div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#5C5C57]">کسری / اسکن‌نشده</div>
          <div className="text-sm font-black font-mono tabular-nums text-[#B91C1C] mt-0.5">
            {reconciliation.missing.length} لیبل{' '}
            <span className="text-[11px] font-semibold">
              ({reconciliation.missingKg.toFixed(2)} kg)
            </span>
          </div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#5C5C57]">جابجاشده / مازاد بازگشتی</div>
          <div className="text-sm font-black font-mono tabular-nums text-[#B45309] mt-0.5">
            {reconciliation.misplaced.length + reconciliation.restoredCandidates.length} لیبل{' '}
            <span className="text-[11px] font-semibold">
              ({(reconciliation.misplacedKg + reconciliation.restoredKg).toFixed(2)} kg)
            </span>
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      {reconciliation.expectedCount > 0 && (
        <div className="bg-white rounded-xl border border-[#E5E5DF] px-3 py-2 flex items-center gap-3">
          <span className="text-[11px] font-bold text-[#5C5C57] whitespace-nowrap">
            پیشرفت شمارش:
          </span>
          <div className="flex-1 h-2 bg-[#EFEFEA] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F5C52] rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="text-xs font-mono font-black text-[#0F5C52] tabular-nums">
            {progressPct}%
          </span>
        </div>
      )}

      {/* Tabs + Search + Finalize Button */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
        <div className="p-2.5 border-b border-[#EFEFEA] bg-[#FBFBF9] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {[
              {
                id: 'summary' as const,
                label: `مغایرت کالاها (${reconciliation.productRows.length})`,
              },
              {
                id: 'missing' as const,
                label: `کسری / اسکن‌نشده (${reconciliation.missing.length})`,
              },
              {
                id: 'matched' as const,
                label: `تاییدشده (${reconciliation.matched.length})`,
              },
              {
                id: 'anomalies' as const,
                label: `جابجاشده و مازاد (${
                  reconciliation.misplaced.length +
                  reconciliation.restoredCandidates.length +
                  unknownCodes.length
                })`,
              },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeTab === t.id
                    ? 'bg-[#0F5C52] text-white shadow-2xs'
                    : 'bg-white border border-[#E5E5DF] text-[#5C5C57] hover:text-[#171717]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            {activeTab !== 'summary' && (
              <div className="relative flex-1 sm:w-52">
                <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی QR، کالا، رنگ..."
                  className="w-full bg-white border border-[#D4D4CC] rounded-lg pr-8 pl-2.5 py-1.5 text-xs outline-none focus:border-[#0F5C52]"
                />
              </div>
            )}

            <button
              type="button"
              onClick={handleFinalizeStocktaking}
              disabled={selectedActionsCount === 0}
              className="px-3.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-45 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition shadow-sm"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>
                ثبت نهایی تعدیل ({selectedActionsCount} مورد انتخابی)
              </span>
            </button>
          </div>
        </div>

        {/* TAB 1: Product-Level Reconciliation Summary */}
        {activeTab === 'summary' && (
          <div>
            {reconciliation.productRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8A8A82]">
                هیچ لیبل فعالی در محدوده انبار انتخابی یافت نشد.
              </div>
            ) : (
              <>
                {/* Mobile Cards */}
                <div className="md:hidden divide-y divide-[#EFEFEA]">
                  {reconciliation.productRows.map((row) => {
                    const diffKg = Number((row.scannedKg - row.expectedKg).toFixed(2));
                    const diffVal = Math.round(diffKg * row.unitCost);
                    return (
                      <div key={row.productId} className="p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-[#171717]">{row.productTitle}</div>
                            <div className="text-[10px] font-mono text-[#8A8A82]">{row.productCode}</div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md font-mono font-bold text-[11px] ${
                              diffKg === 0
                                ? 'bg-[#ECF5F3] text-[#0F5C52]'
                                : diffKg < 0
                                ? 'bg-[#FEF2F2] text-[#B91C1C]'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {diffKg === 0 ? 'منطبق ✓' : `${diffKg > 0 ? '+' : ''}${diffKg} kg`}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 bg-[#FBFBF9] rounded-lg p-2 text-[11px]">
                          <div>
                            <div className="text-[#8A8A82]">سیستم</div>
                            <div className="font-mono font-bold">
                              {row.expectedCount} ط ({row.expectedKg}kg)
                            </div>
                          </div>
                          <div>
                            <div className="text-[#8A8A82]">اسکن‌شده</div>
                            <div className="font-mono font-bold text-[#15803D]">
                              {row.scannedCount} ط ({row.scannedKg}kg)
                            </div>
                          </div>
                          <div>
                            <div className="text-[#8A8A82]">ارزش مغایرت</div>
                            <div className="font-mono font-bold text-[#171717]">
                              {diffVal !== 0 ? formatCurrency(Math.abs(diffVal), settings.currency) : '۰'}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#F7F7F5] text-[#5C5C57] border-b border-[#EFEFEA] font-semibold">
                      <tr>
                        <th className="p-2.5">نام کالا</th>
                        <th className="p-2.5 text-center">انتظاری سیستم</th>
                        <th className="p-2.5 text-center">اسکن فیزیکی</th>
                        <th className="p-2.5 text-center">کسری (لیبل)</th>
                        <th className="p-2.5 text-center">جابجا/مازاد</th>
                        <th className="p-2.5 text-left">اختلاف وزن (kg)</th>
                        <th className="p-2.5 text-left">ارزش ریالی مغایرت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEFEA]">
                      {reconciliation.productRows.map((row) => {
                        const diffKg = Number((row.scannedKg - row.expectedKg).toFixed(2));
                        const diffVal = Math.round(diffKg * row.unitCost);
                        return (
                          <tr key={row.productId} className="hover:bg-[#FBFBF9]">
                            <td className="p-2.5 font-bold text-[#171717]">
                              {row.productTitle}{' '}
                              <span className="text-[10px] font-mono text-[#8A8A82]">
                                ({row.productCode})
                              </span>
                            </td>
                            <td className="p-2.5 text-center font-mono">
                              {row.expectedCount} لیبل · {row.expectedKg.toFixed(2)} kg
                            </td>
                            <td className="p-2.5 text-center font-mono font-bold text-[#15803D]">
                              {row.scannedCount} لیبل · {row.scannedKg.toFixed(2)} kg
                            </td>
                            <td className="p-2.5 text-center font-mono text-[#B91C1C]">
                              {row.missingCount > 0 ? `${row.missingCount} (${row.missingKg} kg)` : '—'}
                            </td>
                            <td className="p-2.5 text-center font-mono text-[#B45309]">
                              {row.extraCount > 0 ? `+${row.extraCount} (${row.extraKg} kg)` : '—'}
                            </td>
                            <td
                              className={`p-2.5 text-left font-mono font-black ${
                                diffKg === 0
                                  ? 'text-[#0F5C52]'
                                  : diffKg < 0
                                  ? 'text-[#B91C1C]'
                                  : 'text-[#B45309]'
                              }`}
                            >
                              {diffKg === 0 ? '۰ (منطبق)' : `${diffKg > 0 ? '+' : ''}${diffKg.toFixed(2)} kg`}
                            </td>
                            <td className="p-2.5 text-left font-mono font-semibold">
                              {diffVal === 0
                                ? '—'
                                : `${diffVal > 0 ? '+' : '-'}${formatCurrency(Math.abs(diffVal), settings.currency)}`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: Missing / Unscanned Labels */}
        {activeTab === 'missing' && (
          <div className="space-y-2 p-2.5">
            {filteredMissing.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3 py-2 text-xs">
                <span className="font-bold text-[#B91C1C]">
                  لیبل‌هایی که هنوز اسکن نشده‌اند ({filteredMissing.length} مورد). برای کسر قطعی از موجودی، تیک آن‌ها را بزنید:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const allIds = filteredMissing.map((l) => l.id);
                    const allChecked = allIds.every((id) => writeOffMissingIds.includes(id));
                    setWriteOffMissingIds(allChecked ? [] : allIds);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#FECACA] text-[#B91C1C] font-bold"
                >
                  تیک / لغو همه کسری‌ها
                </button>
              </div>
            )}

            {filteredMissing.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#15803D] font-bold">
                عالی! تمام لیبل‌های مورد انتظار این انبار اسکن و تایید شده‌اند.
              </div>
            ) : (
              <div className="divide-y divide-[#EFEFEA] border border-[#E5E5DF] rounded-xl overflow-hidden">
                {filteredMissing.map((lbl) => {
                  const checked = writeOffMissingIds.includes(lbl.id);
                  return (
                    <div
                      key={lbl.id}
                      className={`p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                        checked ? 'bg-[#FEF2F2]/70' : 'bg-white'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setWriteOffMissingIds((prev) =>
                              prev.includes(lbl.id)
                                ? prev.filter((id) => id !== lbl.id)
                                : [...prev, lbl.id]
                            )
                          }
                          className="accent-[#B91C1C] w-4 h-4 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-[#0F5C52]" dir="ltr">
                              {lbl.qrCode}
                            </span>
                            <span className="font-bold text-[#171717]">{lbl.productTitle}</span>
                            <span className="text-[#5C5C57]">
                              ({lbl.packageType === 'roll' ? 'طاقه' : 'کامپکت'} · {lbl.colorName})
                            </span>
                          </div>
                          <div className="text-[11px] text-[#8A8A82]">
                            مکان سیستم: {lbl.warehousePath || '-'} · وزن:{' '}
                            <strong className="font-mono text-[#171717]">
                              {Number(lbl.weightKg).toFixed(2)} kg
                            </strong>
                          </div>
                        </div>
                      </label>

                      <button
                        type="button"
                        onClick={() => handleQuickMarkExpectedFound(lbl)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#ECF5F3] hover:bg-[#DDF0EC] text-[#0F5C52] font-bold text-[11px] shrink-0"
                      >
                        ✓ تایید موجود (اسکن دستی)
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Matched / Confirmed Labels */}
        {activeTab === 'matched' && (
          <div className="p-2.5">
            {filteredMatched.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8A8A82]">
                هنوز هیچ لیبلی اسکن و تایید نشده است.
              </div>
            ) : (
              <div className="divide-y divide-[#EFEFEA] border border-[#E5E5DF] rounded-xl overflow-hidden">
                {filteredMatched.map((lbl) => (
                  <div
                    key={lbl.id}
                    className="p-2.5 bg-white flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                      <span className="font-mono font-bold text-[#0F5C52]" dir="ltr">
                        {lbl.qrCode}
                      </span>
                      <span className="font-bold text-[#171717]">{lbl.productTitle}</span>
                      <span className="text-[#5C5C57]">
                        ({lbl.packageType === 'roll' ? 'طاقه' : 'کامپکت'} · {lbl.colorName})
                      </span>
                      <span className="font-mono font-bold text-[#171717]">
                        {Number(lbl.weightKg).toFixed(2)} kg
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUnscanLabel(lbl.id)}
                      className="p-1.5 text-[#8A8A82] hover:text-[#B91C1C] rounded-lg"
                      title="حذف از لیست اسکن‌شده"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Misplaced, Restored Candidates & Unknown Codes */}
        {activeTab === 'anomalies' && (
          <div className="p-3 space-y-3 text-xs">
            {/* Misplaced labels from other warehouses */}
            <div className="space-y-1.5">
              <h4 className="font-black text-amber-800 flex items-center gap-1.5">
                <ArrowLeftRight className="w-4 h-4" />
                <span>
                  لیبل‌های جابجاشده از انبارهای دیگر ({filteredMisplaced.length})
                </span>
              </h4>
              {filteredMisplaced.length === 0 ? (
                <p className="text-[#8A8A82] text-[11px]">موردی ثبت نشده است.</p>
              ) : (
                <div className="divide-y divide-amber-200 border border-amber-200 rounded-xl overflow-hidden bg-amber-50/40">
                  {filteredMisplaced.map((lbl) => {
                    const checked = moveMisplacedIds.includes(lbl.id);
                    return (
                      <div key={lbl.id} className="p-2.5 flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                          <input
                            type="checkbox"
                            disabled={targetWarehouseId === 'all'}
                            checked={checked}
                            onChange={() =>
                              setMoveMisplacedIds((prev) =>
                                prev.includes(lbl.id)
                                  ? prev.filter((id) => id !== lbl.id)
                                  : [...prev, lbl.id]
                              )
                            }
                            className="accent-amber-600 w-4 h-4"
                          />
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-[#0F5C52] ml-2" dir="ltr">
                              {lbl.qrCode}
                            </span>
                            <span className="font-bold">{lbl.productTitle}</span> ({lbl.colorName}) —{' '}
                            <strong className="font-mono">{Number(lbl.weightKg).toFixed(2)} kg</strong>
                            <div className="text-[11px] text-amber-900 mt-0.5">
                              مکان ثبت‌شده در سیستم: <strong>{lbl.warehousePath || '-'}</strong> → انتقال خودکار با حواله به{' '}
                              <strong>{targetWarehouseLabel}</strong>
                            </div>
                          </div>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleUnscanLabel(lbl.id)}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Restored candidates (previously dispatched / adjusted_out) */}
            <div className="space-y-1.5">
              <h4 className="font-black text-blue-800">
                لیبل‌های مازاد / بازگشتی (قبلاً خارج‌شده یا کسرشده: {filteredRestored.length})
              </h4>
              {filteredRestored.length === 0 ? (
                <p className="text-[#8A8A82] text-[11px]">موردی ثبت نشده است.</p>
              ) : (
                <div className="divide-y divide-blue-200 border border-blue-200 rounded-xl overflow-hidden bg-blue-50/40">
                  {filteredRestored.map((lbl) => {
                    const checked = restoreDispatchedIds.includes(lbl.id);
                    return (
                      <div key={lbl.id} className="p-2.5 flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setRestoreDispatchedIds((prev) =>
                                prev.includes(lbl.id)
                                  ? prev.filter((id) => id !== lbl.id)
                                  : [...prev, lbl.id]
                              )
                            }
                            className="accent-blue-600 w-4 h-4"
                          />
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-blue-700 ml-2" dir="ltr">
                              {lbl.qrCode}
                            </span>
                            <span className="font-bold">{lbl.productTitle}</span> ({lbl.colorName}) —{' '}
                            <strong className="font-mono">{Number(lbl.weightKg).toFixed(2)} kg</strong>
                            <div className="text-[11px] text-blue-900 mt-0.5">
                              وضعیت فعلی سیستم: {lbl.status === 'dispatched' ? 'خارج‌شده' : 'کسری انبارگردانی'} → بازیابی به موجودی انبار
                            </div>
                          </div>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleUnscanLabel(lbl.id)}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Unknown QR codes */}
            {unknownCodes.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="font-black text-rose-700">
                  بارکدهای ناشناخته (ثبت‌نشده در سیستم: {unknownCodes.length})
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {unknownCodes.map((code) => (
                    <span
                      key={code}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-mono text-[11px]"
                    >
                      <span dir="ltr">{code}</span>
                      <button
                        type="button"
                        onClick={() => setUnknownCodes((prev) => prev.filter((c) => c !== code))}
                        className="hover:text-rose-950"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Printable Official Label Stocktaking Minutes Modal */}
      {showPrintModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 print:static print:p-0 print:bg-white">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col border border-[#E5E5DF] overflow-hidden print:max-h-none print:shadow-none print:border-none">
            <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between no-print">
              <span className="font-bold text-sm text-[#171717]">
                صورتجلسه انبارگردانی با لیبل QR — {targetWarehouseLabel}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-1.5 bg-[#0F5C52] text-white rounded-lg text-xs font-semibold flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>چاپ صورتجلسه</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintModal(false)}
                  className="p-1 text-[#5C5C57] hover:text-[#171717]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="flex items-center justify-between border-b-2 border-[#171717] pb-3">
                <div>
                  <h2 className="font-black text-base text-[#171717]">{settings.companyName}</h2>
                  <p className="text-[11px] text-[#5C5C57]">صورتجلسه رسمی انبارگردانی و تطبیق لیبل‌های QR</p>
                </div>
                <div className="text-left font-mono">
                  <div>تاریخ شمارش: <strong>{date}</strong></div>
                  <div>انبار: <strong>{targetWarehouseLabel}</strong></div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 bg-[#FBFBF9] p-3 rounded-lg border border-[#E5E5DF] text-center">
                <div>
                  <div className="text-[10px] text-[#5C5C57]">انتظاری سیستم</div>
                  <div className="font-mono font-bold">{reconciliation.expectedCount} ({reconciliation.expectedKg}kg)</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#5C5C57]">تاییدشده</div>
                  <div className="font-mono font-bold text-[#15803D]">{reconciliation.matched.length} ({reconciliation.matchedKg}kg)</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#5C5C57]">کسری</div>
                  <div className="font-mono font-bold text-[#B91C1C]">{reconciliation.missing.length} ({reconciliation.missingKg}kg)</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#5C5C57]">جابجا / مازاد</div>
                  <div className="font-mono font-bold text-[#B45309]">
                    {reconciliation.misplaced.length + reconciliation.restoredCandidates.length}
                  </div>
                </div>
              </div>

              <table className="w-full text-right border border-[#D4D4CC]">
                <thead className="bg-[#EFEFEA]">
                  <tr>
                    <th className="p-2 border-l border-[#D4D4CC]">نام کالا</th>
                    <th className="p-2 border-l border-[#D4D4CC] text-center">سیستم (تعداد/وزن)</th>
                    <th className="p-2 border-l border-[#D4D4CC] text-center">شمارش‌شده</th>
                    <th className="p-2 text-left">مغایرت (kg)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5DF]">
                  {reconciliation.productRows.map((r) => {
                    const diff = Number((r.scannedKg - r.expectedKg).toFixed(2));
                    return (
                      <tr key={r.productId}>
                        <td className="p-2 border-l border-[#E5E5DF] font-semibold">{r.productTitle}</td>
                        <td className="p-2 border-l border-[#E5E5DF] text-center font-mono">
                          {r.expectedCount} / {r.expectedKg.toFixed(2)} kg
                        </td>
                        <td className="p-2 border-l border-[#E5E5DF] text-center font-mono">
                          {r.scannedCount} / {r.scannedKg.toFixed(2)} kg
                        </td>
                        <td className="p-2 text-left font-mono font-bold">
                          {diff === 0 ? '۰' : `${diff > 0 ? '+' : ''}${diff.toFixed(2)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {reconciliation.missing.length > 0 && (
                <div>
                  <div className="font-bold text-[#B91C1C] mb-1">
                    فهرست بارکدهای کسری (اسکن‌نشده):
                  </div>
                  <div className="font-mono text-[11px] bg-[#FEF2F2] p-2.5 rounded-lg border border-[#FECACA] leading-relaxed">
                    {reconciliation.missing
                      .map((l) => `${l.qrCode} (${l.productTitle} ${Number(l.weightKg).toFixed(2)}kg)`)
                      .join(' · ')}
                  </div>
                </div>
              )}

              {reconciliation.misplaced.length > 0 && (
                <div>
                  <div className="font-bold text-amber-800 mb-1">
                    فهرست بارکدهای جابجاشده از انبار دیگر:
                  </div>
                  <div className="font-mono text-[11px] bg-amber-50 p-2.5 rounded-lg border border-amber-200 leading-relaxed">
                    {reconciliation.misplaced
                      .map((l) => `${l.qrCode} [مبدا: ${l.warehousePath}]`)
                      .join(' · ')}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-6 pt-8 text-center font-semibold text-[#5C5C57]">
                <div>امضا مسئول شمارش</div>
                <div>امضا انباردار مسئول</div>
                <div>امضا مدیر مالی / مدیریت</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
