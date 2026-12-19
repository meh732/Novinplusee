import React, { useMemo, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { useAuth } from '../../context/AuthContext';
import type { WarehouseTransfer } from '../../types/accounting';
import {
  buildWarehouseTree,
  flattenWarehouseTree,
  getDescendantWarehouseIds,
} from '../../utils/warehouseUtils';
import { getProductDisplayUnit, isYarnProduct } from '../../utils/productUnits';
import { getCurrentShamsiDate } from '../../utils/dateUtils';
import { ShamsiDateInput } from '../common/ShamsiDateInput';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import { InlineQrScannerBox, type QrScanFeedback } from './InlineQrScannerBox';
import {
  ArrowLeftRight,
  CheckCircle2,
  AlertCircle,
  Plus,
  Trash2,
  Printer,
  Search,
  Package,
  Tag,
  X,
} from 'lucide-react';

interface BulkTransferDraft {
  id: string;
  productId: string;
  packageCount: string;
  quantity: string;
}

export const WarehouseTransfersView: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    warehouses,
    products,
    fabricLabels,
    warehouseTransfers,
    settings,
    createWarehouseTransfer,
  } = useAccounting();

  const treeNodes = useMemo(
    () => buildWarehouseTree(warehouses, fabricLabels),
    [warehouses, fabricLabels]
  );
  const flatWarehouses = useMemo(() => flattenWarehouseTree(treeNodes), [treeNodes]);

  const [fromWarehouseId, setFromWarehouseId] = useState<string>(warehouses[0]?.id || 'wh-main');
  const [toWarehouseId, setToWarehouseId] = useState<string>(warehouses[1]?.id || '');
  const [date, setDate] = useState<string>(getCurrentShamsiDate());
  const [driverName, setDriverName] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // Mode inside transfer builder: QR labels vs Bulk (yarn/general)
  const [itemMode, setItemMode] = useState<'labels' | 'bulk'>('labels');
  const [labelSearch, setLabelSearch] = useState<string>('');
  const [labelProductFilter, setLabelProductFilter] = useState<string>('');
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);

  const [bulkRows, setBulkRows] = useState<BulkTransferDraft[]>([
    { id: 'blk-1', productId: '', packageCount: '1', quantity: '' },
  ]);

  const [printTransfer, setPrintTransfer] = useState<WarehouseTransfer | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  };

  // In-stock labels located in the selected source warehouse (and its children)
  const availableSourceLabels = useMemo(() => {
    if (!fromWarehouseId) return [];
    const allowedIds = new Set(getDescendantWarehouseIds(fromWarehouseId, warehouses));
    const q = labelSearch.trim().toLowerCase();
    return fabricLabels.filter((l) => {
      if (l.status !== 'in_stock') return false;
      if (!allowedIds.has(l.warehouseId)) return false;
      if (labelProductFilter && l.productId !== labelProductFilter) return false;
      if (q) {
        const hay = `${l.qrCode} ${l.productTitle} ${l.colorName} ${l.lotNumber || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fabricLabels, fromWarehouseId, warehouses, labelProductFilter, labelSearch]);

  const selectedLabelsList = useMemo(() => {
    const byId = new Map(fabricLabels.map((l) => [l.id, l]));
    return selectedLabelIds
      .map((id) => byId.get(id))
      .filter((l): l is NonNullable<typeof l> => Boolean(l));
  }, [fabricLabels, selectedLabelIds]);

  const selectedLabelsSummary = useMemo(() => {
    return {
      count: selectedLabelsList.length,
      weightKg: selectedLabelsList.reduce((s, l) => s + (Number(l.weightKg) || 0), 0),
    };
  }, [selectedLabelsList]);

  const toggleLabel = (id: string) => {
    setSelectedLabelIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev]
    );
  };

  const handleScanTransferLabel = (rawCode: string): QrScanFeedback => {
    const clean = rawCode.trim();
    const lbl = fabricLabels.find(
      (l) => l.qrCode.trim().toLowerCase() === clean.toLowerCase()
    );
    if (!lbl) {
      return {
        type: 'error',
        text: `بارکد «${clean}» در سیستم لیبل‌های انبار یافت نشد.`,
      };
    }
    if (lbl.status !== 'in_stock') {
      const statusFa =
        lbl.status === 'dispatched'
          ? 'خارج‌شده از انبار'
          : lbl.status === 'adjusted_out'
          ? 'کسری انبارگردانی'
          : 'رزروشده';
      return {
        type: 'error',
        text: `لیبل ${lbl.qrCode} در وضعیت «${statusFa}» است و قابل انتقال بین انبار نیست.`,
      };
    }
    if (selectedLabelIds.includes(lbl.id)) {
      return {
        type: 'warning',
        text: `لیبل ${lbl.qrCode} (${lbl.productTitle} — ${Number(lbl.weightKg).toFixed(2)} kg) قبلاً به لیست این حواله اضافه شده است.`,
      };
    }

    if (!fromWarehouseId) {
      setFromWarehouseId(lbl.warehouseId);
      setSelectedLabelIds((prev) => [lbl.id, ...prev]);
      return {
        type: 'success',
        text: `انبار مبدا روی «${lbl.warehousePath || 'انبار لیبل'}» تنظیم و لیبل ${lbl.qrCode} (${lbl.productTitle} — ${Number(lbl.weightKg).toFixed(2)} kg) اضافه شد.`,
      };
    }

    const allowedSourceIds = new Set(getDescendantWarehouseIds(fromWarehouseId, warehouses));
    if (!allowedSourceIds.has(lbl.warehouseId)) {
      return {
        type: 'warning',
        text: `لیبل ${lbl.qrCode} در «${lbl.warehousePath || 'انبار دیگر'}» قرار دارد و متعلق به انبار مبدا انتخابی نیست.`,
        actionLabel: 'تغییر انبار مبدا به انبار این لیبل',
        onAction: () => {
          setFromWarehouseId(lbl.warehouseId);
          setSelectedLabelIds([lbl.id]);
        },
      };
    }

    setSelectedLabelIds((prev) => [lbl.id, ...prev]);
    return {
      type: 'success',
      text: `لیبل ${lbl.qrCode} · ${lbl.productTitle} (${lbl.colorName}) — ${Number(lbl.weightKg).toFixed(2)} kg به حواله اضافه شد.`,
    };
  };

  const handleSubmitTransfer = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (warehouses.length < 2) {
      showNotice(
        'error',
        'برای ثبت حواله بین انبار، حداقل ۲ انبار یا زیرانبار باید در تب «ساختار انبارها» تعریف شده باشد.'
      );
      return;
    }
    if (!fromWarehouseId || !toWarehouseId) {
      showNotice('error', 'انبار مبدا و انبار مقصد را انتخاب نمایید.');
      return;
    }
    if (fromWarehouseId === toWarehouseId) {
      showNotice('error', 'انبار مبدا و انبار مقصد نمی‌توانند یکسان باشند.');
      return;
    }

    const validBulk = bulkRows
      .filter((r) => r.productId && parseFloat(r.quantity) > 0)
      .map((r) => {
        const prod = products.find((p) => p.id === r.productId);
        return {
          productId: r.productId,
          packageCount: Math.max(0, parseInt(r.packageCount, 10) || 0),
          quantity: parseFloat(r.quantity),
          packageType: (prod && isYarnProduct(prod) ? 'carton' : 'unit') as 'carton' | 'unit',
        };
      });

    const res = createWarehouseTransfer({
      fromWarehouseId,
      toWarehouseId,
      date: date || getCurrentShamsiDate(),
      labelIds: selectedLabelIds,
      bulkItems: validBulk,
      driverName,
      notes,
      operatorName: currentUser?.fullName || currentUser?.username,
    });

    if (!res.success) {
      showNotice('error', res.message || 'خطا در ثبت حواله انتقال بین انبار.');
      return;
    }

    setSelectedLabelIds([]);
    setBulkRows([{ id: `blk-${Date.now()}`, productId: '', packageCount: '1', quantity: '' }]);
    setDriverName('');
    setNotes('');
    showNotice(
      'success',
      `حواله انتقال بین انبار #${res.transfer?.transferNumber} با موفقیت ثبت و در کاردکس هر دو انبار درج شد.`
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-bold text-[#171717] text-sm sm:text-base flex items-center gap-2">
          <ArrowLeftRight className="w-4 h-4 text-[#0F5C52]" />
          <span>حواله انتقال بین انبارها</span>
        </h3>
        <p className="text-[11px] text-[#5C5C57] mt-0.5">
          جابجایی دقیق طاقه/کامپکت (با بارکد QR) و نخ/کارتن بین انبارها و زیرانبارها همراه با ثبت خودکار در کاردکس انبار مبدا و مقصد
        </p>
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

      {warehouses.length < 2 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
          در حال حاضر فقط یک انبار تعریف شده است. برای جابجایی بین انبارها، ابتدا از تب «ساختار انبارها» انبار یا زیرانبار دوم (مثلاً انبار بافندگی، انبار رنگرزی یا سالن ۲) را ایجاد کنید.
        </div>
      )}

      {/* Transfer Builder Card */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] p-4 space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="ledger-label">انبار مبدا (خروج از) *</label>
            <select
              value={fromWarehouseId}
              onChange={(e) => {
                setFromWarehouseId(e.target.value);
                setSelectedLabelIds([]);
              }}
              className="ledger-input font-semibold"
              required
            >
              <option value="">-- انتخاب انبار مبدا --</option>
              {flatWarehouses.map((n) => (
                <option key={n.warehouse.id} value={n.warehouse.id}>
                  {'— '.repeat(n.depth)}
                  {n.warehouse.name} ({n.warehouse.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="ledger-label">انبار مقصد (ورود به) *</label>
            <select
              value={toWarehouseId}
              onChange={(e) => setToWarehouseId(e.target.value)}
              className="ledger-input font-semibold"
              required
            >
              <option value="">-- انتخاب انبار مقصد --</option>
              {flatWarehouses.map((n) => (
                <option key={n.warehouse.id} value={n.warehouse.id}>
                  {'— '.repeat(n.depth)}
                  {n.warehouse.name} ({n.warehouse.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="ledger-label">تاریخ حواله انتقال</label>
            <ShamsiDateInput
              value={date}
              onChange={setDate}
              className="ledger-input font-mono text-center font-bold"
              required
            />
          </div>

          <div>
            <label className="ledger-label">تحویل‌گیرنده / راننده</label>
            <input
              type="text"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="اختیاری..."
              className="ledger-input"
            />
          </div>

          <div>
            <label className="ledger-label">توضیحات حواله</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="علت انتقال..."
              className="ledger-input"
            />
          </div>
        </div>

        {/* Mode Switcher: Fabric Labels (QR) vs Bulk Items (Yarn/Other) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEFEA] pt-3">
          <div className="inline-flex p-0.5 bg-[#EFEFEA] rounded-lg gap-0.5">
            <button
              type="button"
              onClick={() => setItemMode('labels')}
              className={`px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition ${
                itemMode === 'labels' ? 'bg-white text-[#0F5C52] shadow-2xs' : 'text-[#5C5C57]'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>انتقال طاقه / کامپکت با بارکد QR ({selectedLabelsSummary.count})</span>
            </button>
            <button
              type="button"
              onClick={() => setItemMode('bulk')}
              className={`px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition ${
                itemMode === 'bulk' ? 'bg-white text-[#0F5C52] shadow-2xs' : 'text-[#5C5C57]'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>انتقال نخ / کارتن و کالاهای مقداری</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleSubmitTransfer()}
            disabled={warehouses.length < 2}
            className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 text-white rounded-xl font-bold flex items-center gap-1.5 transition"
          >
            <ArrowLeftRight className="w-4 h-4" />
            <span>ثبت قطعی حواله انتقال بین انبار</span>
          </button>
        </div>

        {/* Labels Selection & Live QR Scanning Panel */}
        {itemMode === 'labels' && (
          <div className="space-y-3">
            <InlineQrScannerBox
              accent="emerald"
              title="اسکن لیبل QR جهت حواله بین انبار"
              subtitle="طاقه یا کامپکت‌های خروجی از انبار مبدا را با بارکدخوان لیزری یا دوربین گوشی اسکن کنید تا خودکار به لیست حواله اضافه شوند."
              onScanCode={handleScanTransferLabel}
              disabled={warehouses.length < 2}
              extraRight={
                selectedLabelsSummary.count > 0 ? (
                  <span className="px-2.5 py-1.5 rounded-xl bg-emerald-700 text-white text-[11px] font-black font-mono">
                    {selectedLabelsSummary.count} لیبل · {selectedLabelsSummary.weightKg.toFixed(2)} kg
                  </span>
                ) : null
              }
            />

            {selectedLabelsList.length > 0 && (
              <div className="rounded-xl border border-[#C6E2DC] bg-[#ECF5F3]/50 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-[#0F5C52]">
                    لیبل‌های آماده انتقال ({selectedLabelsSummary.count} طاقه/کامپکت · جمع وزن {selectedLabelsSummary.weightKg.toFixed(2)} kg)
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedLabelIds([])}
                    className="text-[11px] font-bold text-rose-700 hover:underline"
                  >
                    پاک کردن لیست انتخابی
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {selectedLabelsList.map((lbl) => (
                    <span
                      key={lbl.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#C6E2DC] text-[11px]"
                    >
                      <span className="font-mono font-bold text-[#0F5C52]" dir="ltr">
                        {lbl.qrCode}
                      </span>
                      <span className="text-slate-700 font-semibold">{lbl.productTitle}</span>
                      <span className="text-slate-500">({lbl.colorName})</span>
                      <span className="font-mono font-bold text-slate-900">
                        {Number(lbl.weightKg).toFixed(2)}kg
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleLabel(lbl.id)}
                        className="text-slate-400 hover:text-rose-600 transition-colors"
                        title="حذف از لیست حواله"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={labelSearch}
                  onChange={(e) => setLabelSearch(e.target.value)}
                  placeholder="جستجو با کد QR، نام پارچه یا رنگ..."
                  className="w-full bg-[#FBFBF9] border border-[#D4D4CC] rounded-lg pr-8 pl-2.5 py-1.5 text-xs outline-hidden focus:border-[#0F5C52]"
                />
              </div>
              <select
                value={labelProductFilter}
                onChange={(e) => setLabelProductFilter(e.target.value)}
                className="bg-[#FBFBF9] border border-[#D4D4CC] rounded-lg px-2.5 py-1.5 text-xs"
              >
                <option value="">همه کالاهای انبار مبدا</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
              {availableSourceLabels.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const allIds = availableSourceLabels.map((l) => l.id);
                    const allSelected = allIds.every((id) => selectedLabelIds.includes(id));
                    setSelectedLabelIds(allSelected ? [] : allIds);
                  }}
                  className="px-2.5 py-1.5 bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-lg font-semibold"
                >
                  انتخاب / لغو همه ({availableSourceLabels.length})
                </button>
              )}
              {selectedLabelsSummary.count > 0 && (
                <span className="text-[11px] font-bold text-[#0F5C52] font-mono">
                  انتخاب‌شده: {selectedLabelsSummary.count} طاقه ({selectedLabelsSummary.weightKg.toFixed(2)} kg)
                </span>
              )}
            </div>

            <div className="border border-[#E5E5DF] rounded-xl max-h-60 overflow-y-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-[#FBFBF9] text-[#5C5C57] border-b border-[#EFEFEA] sticky top-0">
                  <tr>
                    <th className="p-2 w-8 text-center">✓</th>
                    <th className="p-2 font-mono">کد QR</th>
                    <th className="p-2">کالا</th>
                    <th className="p-2 text-center">بسته‌بندی</th>
                    <th className="p-2">رنگ</th>
                    <th className="p-2 text-left">وزن (kg)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEA]">
                  {availableSourceLabels.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[#8A8A82]">
                        هیچ طاقه/کامپکت موجودی در انبار مبدا یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    availableSourceLabels.map((lbl) => (
                      <tr
                        key={lbl.id}
                        onClick={() => toggleLabel(lbl.id)}
                        className={`cursor-pointer hover:bg-[#FBFBF9] ${
                          selectedLabelIds.includes(lbl.id) ? 'bg-[#ECF5F3]/60' : ''
                        }`}
                      >
                        <td className="p-2 text-center">
                          <input
                            type="checkbox"
                            checked={selectedLabelIds.includes(lbl.id)}
                            onChange={() => toggleLabel(lbl.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="accent-[#0F5C52]"
                          />
                        </td>
                        <td className="p-2 font-mono font-semibold text-[#0F5C52]" dir="ltr">
                          {lbl.qrCode}
                        </td>
                        <td className="p-2 font-semibold text-[#171717]">{lbl.productTitle}</td>
                        <td className="p-2 text-center">
                          {lbl.packageType === 'roll' ? 'طاقه' : 'کامپکت'}
                        </td>
                        <td className="p-2">{lbl.colorName}</td>
                        <td className="p-2 text-left font-mono font-bold tabular-nums">
                          {Number(lbl.weightKg).toFixed(2)} kg
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Bulk Items Transfer Panel */}
        {itemMode === 'bulk' && (
          <div className="space-y-2">
            {bulkRows.map((row, idx) => (
              <div key={row.id} className="grid grid-cols-12 gap-2 items-center">
                <span className="col-span-1 text-center font-mono text-[#8A8A82]">{idx + 1}</span>
                <div className="col-span-5">
                  <select
                    value={row.productId}
                    onChange={(e) =>
                      setBulkRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, productId: e.target.value } : r))
                      )
                    }
                    className="ledger-input py-1.5"
                  >
                    <option value="">-- انتخاب کالا (نخ یا سایر) --</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({getProductDisplayUnit(p)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    min={0}
                    value={row.packageCount}
                    onChange={(e) =>
                      setBulkRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, packageCount: e.target.value } : r))
                      )
                    }
                    placeholder="تعداد کارتن/بسته"
                    className="ledger-input py-1.5 font-mono text-center"
                  />
                </div>
                <div className="col-span-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={row.quantity}
                    onChange={(e) =>
                      setBulkRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, quantity: e.target.value } : r))
                      )
                    }
                    placeholder="وزن (کیلوگرم) / مقدار"
                    className="ledger-input py-1.5 font-mono text-center font-bold"
                  />
                </div>
                <div className="col-span-1 text-center">
                  {bulkRows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setBulkRows((prev) => prev.filter((r) => r.id !== row.id))}
                      className="p-1 text-[#8A8A82] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setBulkRows((prev) => [
                  ...prev,
                  { id: `blk-${Date.now()}`, productId: '', packageCount: '1', quantity: '' },
                ])
              }
              className="px-3 py-1.5 bg-[#FBFBF9] hover:bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-lg font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>افزودن ردیف کالا</span>
            </button>
          </div>
        )}
      </div>

      {/* Transfer History Table */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] font-bold text-xs text-[#171717]">
          تاریخچه حواله‌های انتقال بین انبارها ({warehouseTransfers.length})
        </div>
        <PinchZoomReportWrapper contentMinWidth={720}>
          <table className="w-full text-right text-xs">
            <thead className="bg-[#F7F7F5] text-[#5C5C57] border-b border-[#EFEFEA]">
              <tr>
                <th className="p-3 font-mono">شماره حواله</th>
                <th className="p-3 font-mono">تاریخ</th>
                <th className="p-3">انبار مبدا</th>
                <th className="p-3">انبار مقصد</th>
                <th className="p-3">خلاصه اقلام</th>
                <th className="p-3 text-left">جمع وزن/مقدار</th>
                <th className="p-3 text-center">چاپ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEA]">
              {warehouseTransfers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-[#8A8A82]">
                    هنوز حواله انتقالی بین انبارها ثبت نشده است.
                  </td>
                </tr>
              ) : (
                warehouseTransfers.map((trf) => {
                  const totalQty = trf.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
                  const totalPkgs = trf.items.reduce((s, i) => s + (Number(i.packageCount) || 0), 0);
                  return (
                    <tr key={trf.id} className="hover:bg-[#FBFBF9]">
                      <td className="p-3 font-mono font-bold text-[#0F5C52]">#{trf.transferNumber}</td>
                      <td className="p-3 font-mono text-[#5C5C57]">{trf.date}</td>
                      <td className="p-3 font-semibold text-[#B91C1C]">{trf.fromWarehousePath}</td>
                      <td className="p-3 font-semibold text-[#15803D]">{trf.toWarehousePath}</td>
                      <td className="p-3 text-[#5C5C57]">
                        {trf.items.map((it) => `${it.productTitle} (${it.packageCount} ${it.secondaryUnit || it.unit})`).join(' · ')}
                      </td>
                      <td className="p-3 text-left font-mono font-bold tabular-nums">
                        {totalQty.toFixed(2)} kg {totalPkgs > 0 ? `(${totalPkgs})` : ''}
                      </td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => setPrintTransfer(trf)}
                          className="p-1.5 text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] rounded-lg"
                          title="چاپ برگه حواله انتقال"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </PinchZoomReportWrapper>
      </div>

      {/* Printable Transfer Slip Modal */}
      {printTransfer && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 print:static print:p-0 print:bg-white">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-[#E5E5DF] overflow-hidden print:shadow-none print:border-none">
            <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between no-print">
              <span className="font-bold text-sm text-[#171717]">
                حواله انتقال بین انبارها #{printTransfer.transferNumber}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-1.5 bg-[#0F5C52] text-white rounded-lg text-xs font-semibold flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>چاپ حواله</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintTransfer(null)}
                  className="p-1 text-[#5C5C57] hover:text-[#171717]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between border-b-2 border-[#171717] pb-3">
                <div>
                  <h2 className="font-black text-base text-[#171717]">{settings.companyName}</h2>
                  <p className="text-[11px] text-[#5C5C57]">حواله رسمی انتقال کالا بین انبارها</p>
                </div>
                <div className="text-left font-mono">
                  <div>شماره حواله: <strong>#{printTransfer.transferNumber}</strong></div>
                  <div>تاریخ: <strong>{printTransfer.date}</strong></div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 bg-[#FBFBF9] p-3 rounded-lg border border-[#E5E5DF]">
                <div>انبار مبدا (خروج): <strong className="text-[#B91C1C]">{printTransfer.fromWarehousePath}</strong></div>
                <div>انبار مقصد (ورود): <strong className="text-[#15803D]">{printTransfer.toWarehousePath}</strong></div>
                {printTransfer.driverName && <div>تحویل‌گیرنده / راننده: <strong>{printTransfer.driverName}</strong></div>}
                {printTransfer.notes && <div>شرح: <span>{printTransfer.notes}</span></div>}
              </div>

              <table className="w-full text-right border border-[#D4D4CC]">
                <thead className="bg-[#EFEFEA]">
                  <tr>
                    <th className="p-2 border-l border-[#D4D4CC] text-center w-8">#</th>
                    <th className="p-2 border-l border-[#D4D4CC]">نام کالا</th>
                    <th className="p-2 border-l border-[#D4D4CC] text-center">تعداد بسته</th>
                    <th className="p-2 border-l border-[#D4D4CC] text-left">مقدار / وزن</th>
                    <th className="p-2">کدهای QR / رنگ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5DF]">
                  {printTransfer.items.map((it, idx) => (
                    <tr key={it.id}>
                      <td className="p-2 border-l border-[#E5E5DF] text-center font-mono">{idx + 1}</td>
                      <td className="p-2 border-l border-[#E5E5DF] font-semibold">{it.productTitle}</td>
                      <td className="p-2 border-l border-[#E5E5DF] text-center font-mono">
                        {it.packageCount} {it.secondaryUnit || ''}
                      </td>
                      <td className="p-2 border-l border-[#E5E5DF] text-left font-mono font-bold">
                        {Number(it.quantity).toFixed(2)} {it.unit}
                      </td>
                      <td className="p-2 text-[11px] font-mono text-[#5C5C57] break-words">
                        {[it.colorName, ...(it.qrCodes || [])].filter(Boolean).join(' · ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="grid grid-cols-3 gap-6 pt-8 text-center font-semibold text-[#5C5C57]">
                <div>امضا تحویل‌دهنده (انبار مبدا)</div>
                <div>امضا حمل‌کننده</div>
                <div>امضا تحویل‌گیرنده (انبار مقصد)</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
