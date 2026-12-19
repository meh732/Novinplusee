import React, { useMemo, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { Warehouse } from '../../types/accounting';
import {
  buildWarehouseTree,
  flattenWarehouseTree,
  WarehouseTreeNode,
} from '../../utils/warehouseUtils';
import {
  Warehouse as WarehouseIcon,
  FolderTree,
  Plus,
  Edit2,
  Trash2,
  ChevronDown,
  ChevronLeft,
  Layers,
  Package,
  Scale,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

interface WarehouseTreeManagerProps {
  selectedWarehouseId?: string | null;
  onSelectWarehouse?: (warehouseId: string | null) => void;
}

export const WarehouseTreeManager: React.FC<WarehouseTreeManagerProps> = ({
  selectedWarehouseId,
  onSelectWarehouse,
}) => {
  const { warehouses, fabricLabels, addWarehouse, updateWarehouse, deleteWarehouse } = useAccounting();

  const treeNodes = useMemo(
    () => buildWarehouseTree(warehouses, fabricLabels),
    [warehouses, fabricLabels]
  );
  const flatNodes = useMemo(() => flattenWarehouseTree(treeNodes), [treeNodes]);

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [editingWh, setEditingWh] = useState<Warehouse | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [formState, setFormState] = useState({
    name: '',
    code: '',
    parentId: '' as string,
    managerName: '',
    phone: '',
    address: '',
    description: '',
  });

  const showNotice = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: prev[id] === false ? true : !(prev[id] ?? true) }));
  };

  const isExpanded = (id: string) => expandedIds[id] !== false;

  const openCreateModal = (parentId?: string | null) => {
    setEditingWh(null);
    setFormState({
      name: '',
      code: `WH-${String(warehouses.length + 1).padStart(2, '0')}`,
      parentId: parentId || '',
      managerName: '',
      phone: '',
      address: '',
      description: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (wh: Warehouse) => {
    setEditingWh(wh);
    setFormState({
      name: wh.name,
      code: wh.code,
      parentId: wh.parentId || '',
      managerName: wh.managerName || '',
      phone: wh.phone || '',
      address: wh.address || '',
      description: wh.description || '',
    });
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) {
      showNotice('error', 'نام انبار یا زیرانبار الزامی است.');
      return;
    }

    if (editingWh) {
      const res = updateWarehouse(editingWh.id, {
        name: formState.name.trim(),
        code: formState.code.trim() || editingWh.code,
        parentId: formState.parentId || null,
        managerName: formState.managerName.trim() || undefined,
        phone: formState.phone.trim() || undefined,
        address: formState.address.trim() || undefined,
        description: formState.description.trim() || undefined,
      });
      if (!res.success) {
        showNotice('error', res.message || 'خطا در ویرایش انبار');
        return;
      }
      showNotice('success', `انبار «${formState.name.trim()}» با موفقیت بروزرسانی شد.`);
    } else {
      addWarehouse({
        name: formState.name.trim(),
        code: formState.code.trim() || undefined,
        parentId: formState.parentId || null,
        managerName: formState.managerName.trim() || undefined,
        phone: formState.phone.trim() || undefined,
        address: formState.address.trim() || undefined,
        description: formState.description.trim() || undefined,
        isActive: true,
      });
      if (formState.parentId) {
        setExpandedIds((prev) => ({ ...prev, [formState.parentId]: true }));
      }
      showNotice('success', `انبار جدید «${formState.name.trim()}» ایجاد شد.`);
    }
    setModalOpen(false);
  };

  const handleDelete = (wh: Warehouse) => {
    const res = deleteWarehouse(wh.id);
    if (!res.success) {
      showNotice('error', res.message || 'امکان حذف این انبار وجود ندارد.');
      return;
    }
    if (selectedWarehouseId === wh.id && onSelectWarehouse) {
      onSelectWarehouse(null);
    }
    showNotice('success', `انبار «${wh.name}» حذف شد.`);
  };

  const totalRollsAll = useMemo(
    () => fabricLabels.filter((l) => l.status === 'in_stock' || l.status === 'reserved').length,
    [fabricLabels]
  );
  const totalKgAll = useMemo(
    () =>
      fabricLabels
        .filter((l) => l.status === 'in_stock' || l.status === 'reserved')
        .reduce((s, l) => s + (Number(l.weightKg) || 0), 0),
    [fabricLabels]
  );

  const renderNode = (node: WarehouseTreeNode): React.ReactNode => {
    const hasChildren = node.children.length > 0;
    const expanded = isExpanded(node.warehouse.id);
    const isSelected = selectedWarehouseId === node.warehouse.id;

    return (
      <div key={node.warehouse.id} className="select-none">
        <div
          onClick={() => onSelectWarehouse?.(isSelected ? null : node.warehouse.id)}
          className={`group flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border transition cursor-pointer ${
            isSelected
              ? 'bg-[#ECF5F3] border-[#0F5C52]/40'
              : 'bg-white border-[#E5E5DF] hover:border-[#0F5C52]/30 hover:bg-[#FBFBF9]'
          }`}
          style={{ marginRight: `${Math.min(node.depth * 20, 120)}px` }}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(node.warehouse.id);
                }}
                className="p-1 rounded-md hover:bg-[#EFEFEA] text-[#5C5C57]"
              >
                {expanded ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronLeft className="w-4 h-4" />
                )}
              </button>
            ) : (
              <span className="w-6 h-6 flex items-center justify-center text-[#D4D4CC]">
                <Layers className="w-3.5 h-3.5" />
              </span>
            )}

            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                node.depth === 0
                  ? 'bg-[#0F5C52] text-white'
                  : 'bg-[#ECF5F3] text-[#0F5C52]'
              }`}
            >
              <WarehouseIcon className="w-4 h-4" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-[#171717] text-xs sm:text-sm truncate">
                  {node.warehouse.name}
                </span>
                <span className="text-[10px] font-mono bg-[#F2F2EE] text-[#5C5C57] px-1.5 py-0.5 rounded">
                  {node.warehouse.code}
                </span>
                {node.depth > 0 && (
                  <span className="text-[10px] text-[#8A8A82]">
                    سطح {node.depth + 1}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#5C5C57] flex items-center gap-3 mt-0.5 flex-wrap">
                {node.warehouse.managerName && <span>انباردار: {node.warehouse.managerName}</span>}
                {hasChildren && <span>{node.children.length} زیرمجموعه مستقیم</span>}
                {node.warehouse.description && (
                  <span className="truncate max-w-xs text-[#8A8A82]">{node.warehouse.description}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
              <span className="text-[#171717] font-semibold flex items-center gap-1">
                <Package className="w-3.5 h-3.5 text-[#8A8A82]" />
                {node.totalLabelsCount.toLocaleString('fa-IR')} طاقه
              </span>
              <span className="text-[#0F5C52] font-bold flex items-center gap-1">
                <Scale className="w-3.5 h-3.5 text-[#0F5C52]/70" />
                {node.totalWeightKg.toLocaleString('fa-IR')} kg
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openCreateModal(node.warehouse.id);
                }}
                title="افزودن زیرانبار نامحدود"
                className="px-2.5 py-1 bg-white hover:bg-[#ECF5F3] text-[#0F5C52] border border-[#E5E5DF] hover:border-[#C6E2DC] rounded-lg text-[11px] font-semibold flex items-center gap-1 transition"
              >
                <Plus className="w-3 h-3" />
                <span className="hidden sm:inline">زیرانبار</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openEditModal(node.warehouse);
                }}
                title="ویرایش انبار"
                className="p-1.5 text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] rounded-lg transition"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDelete(node.warehouse);
                }}
                title="حذف انبار"
                className="p-1.5 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {hasChildren && expanded && (
          <div className="mt-1.5 space-y-1.5">
            {node.children.map((child) => renderNode(child))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & Summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h3 className="font-bold text-[#171717] text-sm sm:text-base flex items-center gap-2">
            <FolderTree className="w-4 h-4 text-[#0F5C52]" />
            <span>ساختار درختی انبارها و زیرانبارهای نامحدود</span>
          </h3>
          <p className="text-xs text-[#5C5C57] mt-0.5">
            {warehouses.length} انبار فعال • کل موجودی لیبل‌گذاری‌شده:{' '}
            <span className="font-mono font-semibold text-[#171717] tabular-nums">
              {totalRollsAll.toLocaleString('fa-IR')} طاقه / {totalKgAll.toLocaleString('fa-IR')} کیلوگرم
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal(null)}
          className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>ایجاد انبار اصلی جدید</span>
        </button>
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

      {/* Filter reset bar if selected */}
      {selectedWarehouseId && onSelectWarehouse && (
        <div className="flex items-center justify-between bg-[#ECF5F3] border border-[#C6E2DC] rounded-xl px-3.5 py-2 text-xs text-[#0F5C52]">
          <span>
            انبار انتخاب‌شده:{' '}
            <strong>
              {flatNodes.find((n) => n.warehouse.id === selectedWarehouseId)?.fullPath || ''}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => onSelectWarehouse(null)}
            className="text-[#0F5C52] hover:underline font-bold"
          >
            نمایش همه انبارها
          </button>
        </div>
      )}

      {/* Recursive Tree */}
      <div className="space-y-2">
        {treeNodes.length === 0 ? (
          <div className="p-8 text-center bg-white border border-dashed border-[#D4D4CC] rounded-xl text-[#8A8A82] text-xs">
            هنوز انباری تعریف نشده است. بر روی «ایجاد انبار اصلی جدید» کلیک کنید.
          </div>
        ) : (
          treeNodes.map((root) => renderNode(root))
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-md max-h-[94dvh] sm:max-h-[90dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between shrink-0">
              <h4 className="font-bold text-sm text-[#171717] flex items-center gap-2">
                <WarehouseIcon className="w-4 h-4 text-[#0F5C52]" />
                <span>
                  {editingWh
                    ? `ویرایش انبار: ${editingWh.name}`
                    : formState.parentId
                    ? 'افزودن زیرانبار جدید'
                    : 'ایجاد انبار اصلی جدید'}
                </span>
              </h4>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#8A8A82] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-3">
              <div>
                <label className="ledger-label">نام انبار / سالن / قفسه *</label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) => setFormState((p) => ({ ...p, name: e.target.value }))}
                  placeholder="مثلاً: انبار شماره ۲، سالن پارچه پنبه‌ای، ردیف A"
                  className="ledger-input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="ledger-label">کد انبار</label>
                  <input
                    type="text"
                    value={formState.code}
                    onChange={(e) => setFormState((p) => ({ ...p, code: e.target.value }))}
                    className="ledger-input font-mono"
                  />
                </div>
                <div>
                  <label className="ledger-label">انبار والد (بالادستی)</label>
                  <select
                    value={formState.parentId}
                    onChange={(e) => setFormState((p) => ({ ...p, parentId: e.target.value }))}
                    className="ledger-input"
                  >
                    <option value="">-- انبار ریشه (اصلی) --</option>
                    {flatNodes
                      .filter((n) => n.warehouse.id !== editingWh?.id)
                      .map((n) => (
                        <option key={n.warehouse.id} value={n.warehouse.id}>
                          {'— '.repeat(n.depth)}
                          {n.warehouse.name} ({n.warehouse.code})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="ledger-label">مسئول انبار</label>
                  <input
                    type="text"
                    value={formState.managerName}
                    onChange={(e) => setFormState((p) => ({ ...p, managerName: e.target.value }))}
                    placeholder="نام انباردار"
                    className="ledger-input"
                  />
                </div>
                <div>
                  <label className="ledger-label">تلفن تماس</label>
                  <input
                    type="text"
                    value={formState.phone}
                    onChange={(e) => setFormState((p) => ({ ...p, phone: e.target.value }))}
                    className="ledger-input font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="ledger-label">آدرس / موقعیت</label>
                <input
                  type="text"
                  value={formState.address}
                  onChange={(e) => setFormState((p) => ({ ...p, address: e.target.value }))}
                  className="ledger-input"
                />
              </div>

              <div>
                <label className="ledger-label">توضیحات</label>
                <textarea
                  rows={2}
                  value={formState.description}
                  onChange={(e) => setFormState((p) => ({ ...p, description: e.target.value }))}
                  className="ledger-input"
                />
              </div>

              </div>

              <div className="shrink-0 flex items-center justify-end gap-2 px-4 py-2.5 bg-[#FBFBF9] border-t border-[#EFEFEA] pb-safe">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 bg-white hover:bg-[#F7F7F5] text-[#5C5C57] border border-[#E5E5DF] rounded-xl font-semibold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold transition"
                >
                  {editingWh ? 'ذخیره تغییرات' : 'ثبت انبار'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
