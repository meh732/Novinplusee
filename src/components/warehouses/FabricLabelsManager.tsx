import React, { useMemo, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { FabricCoreType, FabricLabel, FabricPackageType } from '../../types/accounting';
import {
  buildWarehouseTree,
  COMMON_FABRIC_COLORS,
  CORE_TYPE_LABELS,
  CORE_TYPE_OPTIONS,
  flattenWarehouseTree,
  generateStructuredFabricCode,
  getDescendantWarehouseIds,
  getLabelReferenceCode,
  getWarehouseFullPath,
} from '../../utils/warehouseUtils';
import { FabricLabelPrintModal } from './FabricLabelPrintModal';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import {
  Tag,
  Plus,
  QrCode,
  Printer,
  Trash2,
  Search,
  ArrowLeftRight,
  Scale,
  Palette,
  Layers,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';

interface FabricLabelsManagerProps {
  selectedWarehouseId?: string | null;
}

interface BatchWeightRow {
  id: string;
  weightKg: string;
  meterage: string;
  customQr: string;
}

export const FabricLabelsManager: React.FC<FabricLabelsManagerProps> = ({
  selectedWarehouseId,
}) => {
  const {
    products,
    warehouses,
    fabricLabels,
    addFabricLabelsBatchValidated,
    deleteFabricLabel,
    transferFabricLabelsWarehouse,
  } = useAccounting();

  const treeNodes = useMemo(
    () => buildWarehouseTree(warehouses, fabricLabels),
    [warehouses, fabricLabels]
  );
  const flatWarehouses = useMemo(() => flattenWarehouseTree(treeNodes), [treeNodes]);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterProductId, setFilterProductId] = useState('');
  const [filterPackageType, setFilterPackageType] = useState<'' | FabricPackageType>('');
  const [filterStatus, setFilterStatus] = useState<'' | FabricLabel['status']>('');
  const [filterWarehouseId, setFilterWarehouseId] = useState<string>('');

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [printLabels, setPrintLabels] = useState<FabricLabel[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [transferTargetWhId, setTransferTargetWhId] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [entryForm, setEntryForm] = useState({
    productId: products[0]?.id || '',
    warehouseId: selectedWarehouseId || warehouses[0]?.id || '',
    packageType: 'roll' as FabricPackageType,
    colorName: 'سفید',
    colorCode: '#f8fafc',
    lotNumber: '',
    entryType: 'purchase' as 'purchase' | 'production' | 'opening',
    supplierName: '',
    notes: '',
    syncProductStock: true,
    quickWeightsText: '',
    coreType: 'cardboard' as FabricCoreType,
    coreWeightKg: '',
    nylonWeightKg: '',
    otherTareWeightKg: '',
  });

  const [weightRows, setWeightRows] = useState<BatchWeightRow[]>([
    { id: 'wr-1', weightKg: '', meterage: '', customQr: '' },
  ]);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const activeWarehouseFilter = selectedWarehouseId || filterWarehouseId;

  const filteredLabels = useMemo(() => {
    const allowedWhIds = activeWarehouseFilter
      ? new Set(getDescendantWarehouseIds(activeWarehouseFilter, warehouses))
      : null;
    const term = searchTerm.trim().toLowerCase();

    return fabricLabels.filter((lbl) => {
      if (allowedWhIds && !allowedWhIds.has(lbl.warehouseId)) return false;
      if (filterProductId && lbl.productId !== filterProductId) return false;
      if (filterPackageType && lbl.packageType !== filterPackageType) return false;
      if (filterStatus && lbl.status !== filterStatus) return false;
      if (term) {
        const ref = getLabelReferenceCode(lbl);
        const hay = `${lbl.qrCode} ${ref} ${lbl.productTitle} ${lbl.colorName} ${lbl.lotNumber || ''} ${lbl.warehousePath || ''}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [
    fabricLabels,
    activeWarehouseFilter,
    warehouses,
    filterProductId,
    filterPackageType,
    filterStatus,
    searchTerm,
  ]);

  const summaryStats = useMemo(() => {
    const inStock = filteredLabels.filter((l) => l.status === 'in_stock');
    const reserved = filteredLabels.filter((l) => l.status === 'reserved');
    const dispatched = filteredLabels.filter((l) => l.status === 'dispatched');
    return {
      inStockCount: inStock.length,
      inStockKg: inStock.reduce((s, l) => s + (Number(l.weightKg) || 0), 0),
      reservedCount: reserved.length,
      dispatchedCount: dispatched.length,
      dispatchedKg: dispatched.reduce((s, l) => s + (Number(l.weightKg) || 0), 0),
    };
  }, [filteredLabels]);

  const openEntryModal = () => {
    setEntryForm((prev) => ({
      ...prev,
      productId: prev.productId || products[0]?.id || '',
      warehouseId: selectedWarehouseId || prev.warehouseId || warehouses[0]?.id || '',
      quickWeightsText: '',
    }));
    setWeightRows([{ id: `wr-${Date.now()}`, weightKg: '', meterage: '', customQr: '' }]);
    setEntryModalOpen(true);
  };

  const applyQuickWeights = () => {
    const tokens = entryForm.quickWeightsText
      .split(/[\s,،;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const valid = tokens
      .map((t) => Number(t))
      .filter((n) => !Number.isNaN(n) && n > 0);
    if (valid.length === 0) {
      showNotice('error', 'لطفاً وزن‌ها را با فاصله یا ویرگول وارد کنید (مثلاً: 24.5 25.1 23.8)');
      return;
    }
    setWeightRows(
      valid.map((w, i) => ({
        id: `wr-${Date.now()}-${i}`,
        weightKg: String(w),
        meterage: '',
        customQr: '',
      }))
    );
  };

  const handleSaveBatch = (e: React.FormEvent) => {
    e.preventDefault();
    const product = products.find((p) => p.id === entryForm.productId);
    if (!product) {
      showNotice('error', 'لطفاً پارچه / کالا را انتخاب نمایید.');
      return;
    }
    if (!entryForm.warehouseId) {
      showNotice('error', 'لطفاً انبار یا زیرانبار مقصد را انتخاب نمایید.');
      return;
    }
    if (!entryForm.colorName.trim()) {
      showNotice('error', 'نام رنگ پارچه الزامی است.');
      return;
    }

    const validRows = weightRows.filter((r) => Number(r.weightKg) > 0);
    if (validRows.length === 0) {
      showNotice('error', 'حداقل یک طاقه/کامپکت با وزن معتبر وارد کنید.');
      return;
    }

    const coreKg = entryForm.coreType !== 'none' ? Math.max(0, Number(entryForm.coreWeightKg) || 0) : 0;
    const nylonKg = Math.max(0, Number(entryForm.nylonWeightKg) || 0);
    const otherTareKg = Math.max(0, Number(entryForm.otherTareWeightKg) || 0);
    const totalTareKg = Number((coreKg + nylonKg + otherTareKg).toFixed(3));

    if (totalTareKg > 0 && validRows.some((r) => Number(r.weightKg) - totalTareKg <= 0)) {
      showNotice(
        'error',
        `وزن ناخالص هر طاقه باید از مجموع کسر (${totalTareKg.toFixed(2)} kg) بیشتر باشد.`
      );
      return;
    }

    const whPath = getWarehouseFullPath(entryForm.warehouseId, warehouses);
    const { created, rejected } = addFabricLabelsBatchValidated(
      validRows.map((r) => {
        const enteredKg = Number(r.weightKg);
        const netKg = totalTareKg > 0 ? Number((enteredKg - totalTareKg).toFixed(3)) : Number(enteredKg.toFixed(3));
        return {
          productId: product.id,
          productCode: product.code,
          productTitle: product.title,
          packageType: entryForm.packageType,
          colorName: entryForm.colorName.trim(),
          colorCode: entryForm.colorCode,
          weightKg: netKg,
          grossWeightKg: totalTareKg > 0 ? Number(enteredKg.toFixed(3)) : undefined,
          coreWeightKg: coreKg > 0 ? coreKg : undefined,
          nylonWeightKg: nylonKg > 0 ? nylonKg : undefined,
          otherTareWeightKg: otherTareKg > 0 ? otherTareKg : undefined,
          tareWeightKg: totalTareKg > 0 ? totalTareKg : undefined,
          coreType: coreKg > 0 ? entryForm.coreType : undefined,
          meterage: Number(r.meterage) > 0 ? Number(r.meterage) : undefined,
          lotNumber: entryForm.lotNumber.trim() || undefined,
          warehouseId: entryForm.warehouseId,
          warehousePath: whPath,
          entryDate: '',
          entryType: entryForm.entryType,
          supplierName: entryForm.supplierName.trim() || undefined,
          notes: entryForm.notes.trim() || undefined,
          qrCode: r.customQr.trim() || undefined,
        };
      }),
      entryForm.syncProductStock
    );

    if (created.length === 0 && rejected.length > 0) {
      showNotice('error', rejected[0].reason);
      return;
    }

    const totalKg = created.reduce((s, c) => s + c.weightKg, 0);
    setEntryModalOpen(false);
    if (rejected.length > 0) {
      showNotice(
        'error',
        `${created.length} لیبل ثبت شد اما ${rejected.length} بارکد به دلیل تکراری یا یک‌بارمصرف بودن رد شد: ${rejected[0].reason}`
      );
    } else {
      showNotice(
        'success',
        `${created.length} لیبل ${entryForm.packageType === 'roll' ? 'طاقه' : 'کامپکت'} به وزن خالص کل ${totalKg.toFixed(2)} کیلوگرم ثبت و بارکد ساختاریافته صادر شد.`
      );
    }
    setPrintLabels(created);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkTransfer = () => {
    if (selectedIds.length === 0 || !transferTargetWhId) {
      showNotice('error', 'طاقه‌ها و انبار مقصد را انتخاب کنید.');
      return;
    }
    const moved = transferFabricLabelsWarehouse(selectedIds, transferTargetWhId);
    setSelectedIds([]);
    showNotice('success', `${moved} طاقه/کامپکت به انبار جدید منتقل شد.`);
  };

  const handlePrintSelected = () => {
    const targets =
      selectedIds.length > 0
        ? filteredLabels.filter((l) => selectedIds.includes(l.id))
        : filteredLabels.slice(0, 24);
    if (targets.length === 0) {
      showNotice('error', 'لیبلی برای چاپ وجود ندارد.');
      return;
    }
    setPrintLabels(targets);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h3 className="font-bold text-[#171717] text-sm sm:text-base">
            لیبل‌گذاری طاقه و کامپکت پارچه
          </h3>
          <p className="text-xs text-[#5C5C57] mt-0.5">
            ثبت ورود طاقه و کامپکت به انبارهای تو در تو، چاپ لیبل QR و جابجایی بین انبارها
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handlePrintSelected}
            className="px-3.5 py-2 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#E5E5DF] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <Printer className="w-4 h-4 text-[#5C5C57]" />
            <span>
              {selectedIds.length > 0
                ? `چاپ ${selectedIds.length} لیبل انتخاب‌شده`
                : 'چاپ لیبل‌های فیلترشده'}
            </span>
          </button>

          <button
            type="button"
            onClick={openEntryModal}
            className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <Plus className="w-4 h-4" />
            <span>ورود طاقه / کامپکت جدید</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0F5C52]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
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

      {/* Horizontal Ledger Strip */}
      <div className="bg-white border border-[#E5E5DF] rounded-xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#EFEFEA] text-xs">
        <div className="px-4 py-3">
          <span className="text-[11px] text-[#8A8A82] block">موجود در انبار</span>
          <span className="font-bold text-base text-[#171717] font-mono tabular-nums mt-0.5 block">
            {summaryStats.inStockCount.toLocaleString('fa-IR')} عدد
          </span>
        </div>
        <div className="px-4 py-3">
          <span className="text-[11px] text-[#8A8A82] block">وزن کل موجود</span>
          <span className="font-bold text-base text-[#0F5C52] font-mono tabular-nums mt-0.5 block">
            {summaryStats.inStockKg.toFixed(2)} kg
          </span>
        </div>
        <div className="px-4 py-3">
          <span className="text-[11px] text-[#8A8A82] block">رزرو در بیجک خروج</span>
          <span className="font-bold text-base text-[#B45309] font-mono tabular-nums mt-0.5 block">
            {summaryStats.reservedCount.toLocaleString('fa-IR')} عدد
          </span>
        </div>
        <div className="px-4 py-3">
          <span className="text-[11px] text-[#8A8A82] block">خارج‌شده با اسکن QR</span>
          <span className="font-bold text-base text-[#5C5C57] font-mono tabular-nums mt-0.5 block">
            {summaryStats.dispatchedCount.toLocaleString('fa-IR')} عدد ({summaryStats.dispatchedKg.toFixed(1)} kg)
          </span>
        </div>
      </div>

      {/* Filters & Bulk Transfer */}
      <div className="bg-white p-3 rounded-xl border border-[#E5E5DF] space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8A8A82] absolute right-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="جستجو بر اساس کد QR، رنگ، پارت..."
              className="ledger-input pr-9 pl-3 py-2 text-xs"
            />
          </div>

          <select
            value={filterProductId}
            onChange={(e) => setFilterProductId(e.target.value)}
            className="ledger-input py-2 text-xs"
          >
            <option value="">همه پارچه‌ها / کالاها</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          {!selectedWarehouseId && (
            <select
              value={filterWarehouseId}
              onChange={(e) => setFilterWarehouseId(e.target.value)}
              className="ledger-input py-2 text-xs"
            >
              <option value="">همه انبارها و زیرانبارها</option>
              {flatWarehouses.map((n) => (
                <option key={n.warehouse.id} value={n.warehouse.id}>
                  {'— '.repeat(n.depth)}
                  {n.warehouse.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={filterPackageType}
            onChange={(e) => setFilterPackageType(e.target.value as '' | FabricPackageType)}
            className="ledger-input py-2 text-xs"
          >
            <option value="">همه بسته‌بندی‌ها (طاقه و کامپکت)</option>
            <option value="roll">فقط طاقه</option>
            <option value="compact">فقط کامپکت</option>
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as '' | FabricLabel['status'])}
            className="ledger-input py-2 text-xs"
          >
            <option value="">همه وضعیت‌ها</option>
            <option value="in_stock">موجود در انبار</option>
            <option value="reserved">رزرو حواله در حال اسکن</option>
            <option value="dispatched">خارج شده از انبار</option>
            <option value="adjusted_out">کسری انبارگردانی</option>
          </select>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#ECF5F3] border border-[#C6E2DC] rounded-xl px-3 py-2">
            <span className="font-bold text-[#0F5C52]">
              {selectedIds.length} لیبل انتخاب شده است
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={transferTargetWhId}
                onChange={(e) => setTransferTargetWhId(e.target.value)}
                className="border border-[#C6E2DC] rounded-lg px-2.5 py-1.5 bg-white text-xs text-[#171717]"
              >
                <option value="">انتخاب انبار/زیرانبار مقصد جهت جابجایی...</option>
                {flatWarehouses.map((n) => (
                  <option key={n.warehouse.id} value={n.warehouse.id}>
                    {'— '.repeat(n.depth)}
                    {n.warehouse.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleBulkTransfer}
                className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold flex items-center gap-1 transition"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>انتقال به انبار</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2.5 py-1.5 bg-white border border-[#E5E5DF] text-[#5C5C57] hover:bg-[#F7F7F5] rounded-lg font-semibold"
              >
                لغو انتخاب
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Labels Table */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
        <PinchZoomReportWrapper contentMinWidth={780}>
          <table className="w-full text-xs text-right">
            <thead className="bg-[#FBFBF9] text-[#5C5C57] border-b border-[#EFEFEA] font-semibold">
              <tr>
                <th className="p-3 w-8 text-center">
                  <input
                    type="checkbox"
                    checked={
                      filteredLabels.length > 0 &&
                      filteredLabels.every((l) => selectedIds.includes(l.id))
                    }
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filteredLabels.map((l) => l.id) : [])
                    }
                    className="accent-[#0F5C52]"
                  />
                </th>
                <th className="p-3">کد QR</th>
                <th className="p-3">نام پارچه</th>
                <th className="p-3">نوع</th>
                <th className="p-3">رنگ</th>
                <th className="p-3">وزن (کیلوگرم)</th>
                <th className="p-3">انبار و زیرمجموعه</th>
                <th className="p-3">وضعیت</th>
                <th className="p-3 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEA]">
              {filteredLabels.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-10 text-center text-[#8A8A82]">
                    هنوز طاقه یا کامپکتی با این مشخصات ثبت نشده است. با دکمه «ورود طاقه / کامپکت جدید» برچسب بسازید.
                  </td>
                </tr>
              ) : (
                filteredLabels.map((lbl) => {
                  const whPath = lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses);
                  return (
                    <tr key={lbl.id} className="hover:bg-[#FBFBF9] transition">
                      <td className="p-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(lbl.id)}
                          onChange={() => toggleSelect(lbl.id)}
                          className="accent-[#0F5C52]"
                        />
                      </td>
                      <td className="p-3 font-mono font-semibold text-[#171717]" dir="ltr">
                        <div className="flex items-center justify-end gap-1.5">
                          <span>{lbl.qrCode}</span>
                          <QrCode className="w-3.5 h-3.5 text-[#8A8A82]" />
                        </div>
                        {getLabelReferenceCode(lbl) !== lbl.qrCode.toUpperCase() && (
                          <div className="text-[10px] font-bold text-[#0F5C52] text-right mt-0.5">
                            REF: {getLabelReferenceCode(lbl)}
                          </div>
                        )}
                      </td>
                      <td className="p-3 font-semibold text-[#171717]">
                        <div>{lbl.productTitle}</div>
                        {lbl.lotNumber && (
                          <span className="text-[10px] text-[#8A8A82] font-mono">
                            پارت: {lbl.lotNumber}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-[#5C5C57] font-medium">
                        {lbl.packageType === 'roll' ? 'طاقه' : 'کامپکت'}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          {lbl.colorCode && (
                            <span
                              className="w-3 h-3 rounded-full border border-[#D4D4CC] shrink-0"
                              style={{ backgroundColor: lbl.colorCode }}
                            />
                          )}
                          <span className="font-medium text-[#171717]">{lbl.colorName}</span>
                        </div>
                      </td>
                      <td className="p-3 font-mono font-bold text-[#0F5C52] tabular-nums">
                        <div>{Number(lbl.weightKg).toFixed(2)} kg</div>
                        {lbl.grossWeightKg && lbl.tareWeightKg ? (
                          <div className="text-[10px] font-sans font-normal text-[#8A8A82]">
                            ناخالص {Number(lbl.grossWeightKg).toFixed(2)} · کسر {Number(lbl.tareWeightKg).toFixed(2)}
                          </div>
                        ) : null}
                      </td>
                      <td className="p-3 text-[#5C5C57] max-w-[200px] truncate" title={whPath}>
                        {whPath || '-'}
                      </td>
                      <td className="p-3">
                        {lbl.status === 'in_stock' && (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1.5 text-[#15803D] font-semibold text-[11px]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
                              موجود در انبار
                            </span>
                            {lbl.carriedOverFromYear && (
                              <div className="text-[10px] text-[#0F5C52]">
                                منتقل‌شده از سال {lbl.carriedOverFromYear}
                              </div>
                            )}
                          </div>
                        )}
                        {lbl.status === 'reserved' && (
                          <span className="inline-flex items-center gap-1.5 text-[#B45309] font-semibold text-[11px]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#B45309]" />
                            رزرو حواله #{lbl.dispatchNumber}
                          </span>
                        )}
                        {lbl.status === 'dispatched' && (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1.5 text-[#5C5C57] font-medium text-[11px]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#8A8A82]" />
                              فروخته‌شده ({lbl.dispatchedToContactName || `حواله #${lbl.dispatchNumber}`})
                            </span>
                            <div className="text-[10px] text-[#B91C1C] font-medium">
                              یک‌بارمصرف • غیرقابل فروش مجدد
                            </div>
                          </div>
                        )}
                        {lbl.status === 'adjusted_out' && (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1.5 text-[#B91C1C] font-semibold text-[11px]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#B91C1C]" />
                              کسری انبارگردانی
                            </span>
                            {lbl.notes && (
                              <div className="text-[10px] text-[#5C5C57] max-w-[180px] truncate" title={lbl.notes}>
                                {lbl.notes}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPrintLabels([lbl])}
                            title="چاپ لیبل QR این طاقه"
                            className="p-1.5 text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] rounded-lg transition"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {lbl.status === 'in_stock' && (
                            <button
                              type="button"
                              onClick={() => {
                                if (deleteFabricLabel(lbl.id, true)) {
                                  showNotice('success', `لیبل ${lbl.qrCode} حذف شد.`);
                                }
                              }}
                              title="حذف لیبل"
                              className="p-1.5 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg transition"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </PinchZoomReportWrapper>
      </div>

      {/* Entry Batch Modal */}
      {entryModalOpen && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-2xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center shrink-0">
                  <Tag className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="font-bold text-sm text-[#171717] truncate">ورود طاقه / کامپکت جدید و صدور لیبل QR</h4>
                  <p className="text-[11px] text-[#5C5C57] truncate">
                    امکان ثبت گروهی چند طاقه هم‌زمان با توزین دقیق و رنگ اختصاصی
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEntryModalOpen(false)}
                className="p-1.5 text-[#8A8A82] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBatch} className="p-4 overflow-y-auto overscroll-contain flex-1 min-h-0 space-y-3.5 text-xs pb-safe">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="ledger-label">انتخاب پارچه / کالا *</label>
                  <select
                    required
                    value={entryForm.productId}
                    onChange={(e) => setEntryForm((p) => ({ ...p, productId: e.target.value }))}
                    className="ledger-input"
                  >
                    <option value="">-- انتخاب کالا --</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.code}) — موجودی: {p.stockQuantity} {p.unit}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="ledger-label">انبار / زیرانبار مقصد *</label>
                  <select
                    required
                    value={entryForm.warehouseId}
                    onChange={(e) => setEntryForm((p) => ({ ...p, warehouseId: e.target.value }))}
                    className="ledger-input"
                  >
                    <option value="">-- انتخاب انبار --</option>
                    {flatWarehouses.map((n) => (
                      <option key={n.warehouse.id} value={n.warehouse.id}>
                        {'— '.repeat(n.depth)}
                        {n.warehouse.name} ({n.warehouse.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="ledger-label">نوع بسته‌بندی *</label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFEFEA] rounded-xl">
                    <button
                      type="button"
                      onClick={() => setEntryForm((p) => ({ ...p, packageType: 'roll' }))}
                      className={`py-1.5 rounded-lg font-semibold transition ${
                        entryForm.packageType === 'roll'
                          ? 'bg-white text-[#171717] shadow-2xs'
                          : 'text-[#5C5C57] hover:text-[#171717]'
                      }`}
                    >
                      طاقه پارچه
                    </button>
                    <button
                      type="button"
                      onClick={() => setEntryForm((p) => ({ ...p, packageType: 'compact' }))}
                      className={`py-1.5 rounded-lg font-semibold transition ${
                        entryForm.packageType === 'compact'
                          ? 'bg-white text-[#171717] shadow-2xs'
                          : 'text-[#5C5C57] hover:text-[#171717]'
                      }`}
                    >
                      کامپکت
                    </button>
                  </div>
                </div>

                <div>
                  <label className="ledger-label">نوع ورود</label>
                  <select
                    value={entryForm.entryType}
                    onChange={(e) =>
                      setEntryForm((p) => ({
                        ...p,
                        entryType: e.target.value as 'purchase' | 'production' | 'opening',
                      }))
                    }
                    className="ledger-input"
                  >
                    <option value="purchase">ورود از خرید / بنکداری</option>
                    <option value="production">ورود از تولید / رنگرزی</option>
                    <option value="opening">موجودی اول دوره انبار</option>
                  </select>
                </div>

                <div>
                  <label className="ledger-label">شماره پارت / بچ رنگرزی</label>
                  <input
                    type="text"
                    value={entryForm.lotNumber}
                    onChange={(e) => setEntryForm((p) => ({ ...p, lotNumber: e.target.value }))}
                    placeholder="مثلاً: LOT-1404-08"
                    className="ledger-input font-mono"
                  />
                </div>
              </div>

              {/* Color Picker */}
              <div className="p-3.5 bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="font-semibold text-[#171717] flex items-center gap-1.5">
                    <Palette className="w-4 h-4 text-[#0F5C52]" />
                    <span>انتخاب یا تایپ رنگ پارچه *</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={entryForm.colorCode}
                      onChange={(e) => setEntryForm((p) => ({ ...p, colorCode: e.target.value }))}
                      className="w-7 h-7 rounded cursor-pointer border border-[#E5E5DF]"
                    />
                    <input
                      type="text"
                      required
                      value={entryForm.colorName}
                      onChange={(e) => setEntryForm((p) => ({ ...p, colorName: e.target.value }))}
                      placeholder="نام رنگ..."
                      className="border border-[#E5E5DF] rounded-lg px-2.5 py-1.5 w-36 bg-white outline-hidden focus:border-[#0F5C52]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {COMMON_FABRIC_COLORS.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() =>
                        setEntryForm((p) => ({ ...p, colorName: c.name, colorCode: c.hex }))
                      }
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition ${
                        entryForm.colorName === c.name
                          ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                          : 'bg-white text-[#5C5C57] border-[#E5E5DF] hover:border-[#0F5C52]/40'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-black/15"
                        style={{ backgroundColor: c.hex }}
                      />
                      <span>{c.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Tare Deduction (Core Wood/Cardboard + Nylon) */}
              <div className="p-3.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#171717]">
                    کسر وزن مغزی و نایلون (اختیاری — اگر وزن ردیف‌ها ناخالص است)
                  </span>
                  {(() => {
                    const p = products.find((x) => x.id === entryForm.productId);
                    if (!p) return null;
                    const tareSum =
                      (entryForm.coreType !== 'none' ? Math.max(0, Number(entryForm.coreWeightKg) || 0) : 0) +
                      Math.max(0, Number(entryForm.nylonWeightKg) || 0) +
                      Math.max(0, Number(entryForm.otherTareWeightKg) || 0);
                    const sampleW = Number(weightRows[0]?.weightKg) || 25;
                    const netSample = Math.max(0, sampleW - tareSum);
                    const previewCode = generateStructuredFabricCode({
                      productTitle: p.title,
                      productCode: p.code,
                      colorName: entryForm.colorName,
                      weightKg: netSample,
                      seq: 1,
                    });
                    return (
                      <span
                        dir="ltr"
                        className="px-2 py-0.5 rounded bg-[#ECF5F3] border border-[#C6E2DC] text-[10.5px] font-mono font-black text-[#0B463E]"
                      >
                        {previewCode}
                      </span>
                    );
                  })()}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className="text-[10.5px] text-[#5C5C57] block mb-0.5">نوع مغزی</label>
                    <select
                      value={entryForm.coreType}
                      onChange={(e) =>
                        setEntryForm((p) => ({
                          ...p,
                          coreType: e.target.value as FabricCoreType,
                          coreWeightKg: e.target.value === 'none' ? '' : p.coreWeightKg,
                        }))
                      }
                      className="ledger-input py-1.5 text-xs bg-white"
                    >
                      {CORE_TYPE_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10.5px] text-[#5C5C57] block mb-0.5">
                      وزن {CORE_TYPE_LABELS[entryForm.coreType]} (kg)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={entryForm.coreType === 'none'}
                      value={entryForm.coreType === 'none' ? '0' : entryForm.coreWeightKg}
                      onChange={(e) => setEntryForm((p) => ({ ...p, coreWeightKg: e.target.value }))}
                      placeholder="0"
                      className="ledger-input py-1.5 font-mono text-center bg-white disabled:opacity-50"
                    />
                  </div>
                  <div>
                    <label className="text-[10.5px] text-[#5C5C57] block mb-0.5">وزن نایلون (kg)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={entryForm.nylonWeightKg}
                      onChange={(e) => setEntryForm((p) => ({ ...p, nylonWeightKg: e.target.value }))}
                      placeholder="0"
                      className="ledger-input py-1.5 font-mono text-center bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10.5px] text-[#5C5C57] block mb-0.5">سایر کسورات (kg)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={entryForm.otherTareWeightKg}
                      onChange={(e) => setEntryForm((p) => ({ ...p, otherTareWeightKg: e.target.value }))}
                      placeholder="0"
                      className="ledger-input py-1.5 font-mono text-center bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Quick Multi-Weight Import */}
              <div className="p-3.5 bg-[#ECF5F3]/70 border border-[#C6E2DC] rounded-xl space-y-2">
                <label className="font-semibold text-[#0F5C52] flex items-center gap-1.5">
                  <Scale className="w-4 h-4" />
                  <span>ثبت سریع چند طاقه (اوزان را با فاصله یا ویرگول جدا کنید)</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={entryForm.quickWeightsText}
                    onChange={(e) =>
                      setEntryForm((p) => ({ ...p, quickWeightsText: e.target.value }))
                    }
                    placeholder="مثلاً: 24.5 25.2 23.8 26.0"
                    dir="ltr"
                    className="flex-1 border border-[#C6E2DC] rounded-xl px-3 py-1.5 bg-white font-mono outline-hidden focus:border-[#0F5C52]"
                  />
                  <button
                    type="button"
                    onClick={applyQuickWeights}
                    className="px-3.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold shrink-0 transition"
                  >
                    ساخت ردیف‌های وزن
                  </button>
                </div>
              </div>

              {/* Individual Roll Rows */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  {(() => {
                    const tareSum =
                      (entryForm.coreType !== 'none' ? Math.max(0, Number(entryForm.coreWeightKg) || 0) : 0) +
                      Math.max(0, Number(entryForm.nylonWeightKg) || 0) +
                      Math.max(0, Number(entryForm.otherTareWeightKg) || 0);
                    const totalGross = weightRows.reduce((s, r) => s + (Number(r.weightKg) || 0), 0);
                    const totalNet = weightRows.reduce(
                      (s, r) => s + (Number(r.weightKg) > 0 ? Math.max(0, Number(r.weightKg) - tareSum) : 0),
                      0
                    );
                    return (
                      <span className="font-semibold text-[#171717] flex items-center gap-1.5">
                        <Layers className="w-4 h-4 text-[#0F5C52]" />
                        <span>
                          لیست {entryForm.packageType === 'roll' ? 'طاقه‌ها' : 'کامپکت‌ها'} (
                          {weightRows.filter((r) => Number(r.weightKg) > 0).length} عدد — خالص:{' '}
                          <strong className="text-[#0F5C52] font-mono">{totalNet.toFixed(2)} kg</strong>
                          {tareSum > 0 && totalGross > 0 && (
                            <span className="text-[11px] text-[#5C5C57] font-normal mr-1">
                              / ناخالص {totalGross.toFixed(2)} kg
                            </span>
                          )}
                          )
                        </span>
                      </span>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() =>
                      setWeightRows((prev) => [
                        ...prev,
                        { id: `wr-${Date.now()}-${prev.length}`, weightKg: '', meterage: '', customQr: '' },
                      ])
                    }
                    className="px-2.5 py-1 bg-white hover:bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-lg font-semibold flex items-center gap-1 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>افزودن ردیف طاقه</span>
                  </button>
                </div>

                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                  {weightRows.map((row, idx) => (
                    <div key={row.id} className="grid grid-cols-12 gap-2 items-center">
                      <span className="col-span-1 text-center font-mono font-semibold text-[#8A8A82]">
                        {idx + 1}
                      </span>
                      <div className="col-span-4">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={row.weightKg}
                          onChange={(e) =>
                            setWeightRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, weightKg: e.target.value } : r
                              )
                            )
                          }
                          placeholder="وزن (کیلوگرم) *"
                          className="w-full border border-[#E5E5DF] rounded-lg px-2.5 py-1.5 font-mono outline-hidden focus:border-[#0F5C52]"
                        />
                      </div>
                      <div className="col-span-3">
                        <input
                          type="number"
                          step="0.1"
                          value={row.meterage}
                          onChange={(e) =>
                            setWeightRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, meterage: e.target.value } : r
                              )
                            )
                          }
                          placeholder="متراژ (اختیاری)"
                          className="w-full border border-[#E5E5DF] rounded-lg px-2.5 py-1.5 font-mono outline-hidden focus:border-[#0F5C52]"
                        />
                      </div>
                      <div className="col-span-3">
                        <input
                          type="text"
                          value={row.customQr}
                          onChange={(e) =>
                            setWeightRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, customQr: e.target.value } : r
                              )
                            )
                          }
                          placeholder="کد QR (تولید خودکار)"
                          dir="ltr"
                          className="w-full border border-[#E5E5DF] rounded-lg px-2 py-1.5 font-mono outline-hidden focus:border-[#0F5C52] text-[11px]"
                        />
                      </div>
                      <div className="col-span-1 text-center">
                        {weightRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setWeightRows((prev) => prev.filter((r) => r.id !== row.id))
                            }
                            className="p-1 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl px-3 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={entryForm.syncProductStock}
                  onChange={(e) =>
                    setEntryForm((p) => ({ ...p, syncProductStock: e.target.checked }))
                  }
                  className="accent-[#0F5C52]"
                />
                <span className="font-medium text-[#5C5C57]">
                  افزودن خودکار وزن کل طاقه‌ها به موجودی اصلی کالا در انبار (در صورت عدم ثبت فاکتور خرید مجزا)
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#EFEFEA]">
                <button
                  type="button"
                  onClick={() => setEntryModalOpen(false)}
                  className="px-4 py-2 bg-white hover:bg-[#F7F7F5] text-[#5C5C57] border border-[#E5E5DF] rounded-xl font-semibold transition"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold flex items-center gap-1.5 transition"
                >
                  <QrCode className="w-4 h-4" />
                  <span>ثبت در انبار و صدور لیبل‌های QR</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {printLabels && (
        <FabricLabelPrintModal labels={printLabels} onClose={() => setPrintLabels(null)} />
      )}
    </div>
  );
};
