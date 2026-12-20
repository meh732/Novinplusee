import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAccounting } from '../../context/AccountingContext';
import { useAuth } from '../../context/AuthContext';
import type { FabricCoreType, FabricLabel, FabricPackageType, WarehouseReceipt } from '../../types/accounting';
import {
  buildWarehouseTree,
  COMMON_FABRIC_COLORS,
  CORE_TYPE_LABELS,
  CORE_TYPE_OPTIONS,
  flattenWarehouseTree,
  generateStructuredFabricCode,
  getWarehouseFullPath,
} from '../../utils/warehouseUtils';
import {
  getDefaultFabricPackageType,
  getProductDisplayUnit,
  getProductKind,
  isYarnProduct,
} from '../../utils/productUnits';
import { getCurrentShamsiDate } from '../../utils/dateUtils';
import { ShamsiDateInput } from '../common/ShamsiDateInput';
import { FabricLabelPrintModal } from './FabricLabelPrintModal';
import { InvoiceModal } from '../invoices/InvoiceModal';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import {
  Scale,
  Plus,
  Printer,
  Trash2,
  Receipt,
  CheckCircle2,
  AlertCircle,
  QrCode,
  Plug,
  Unplug,
  Warehouse as WarehouseIcon,
  ArrowDownToLine,
  Package,
  Search,
  Layers,
} from 'lucide-react';

interface WarehouseReceiptsViewProps {
  selectedWarehouseId?: string | null;
}

export const WarehouseReceiptsView: React.FC<WarehouseReceiptsViewProps> = ({
  selectedWarehouseId,
}) => {
  const { currentUser } = useAuth();
  const {
    warehouses,
    products,
    contacts,
    fabricLabels,
    warehouseReceipts,
    settings,
    createWarehouseReceipt,
    addRollToWarehouseReceipt,
    removeItemFromWarehouseReceipt,
    updateWarehouseReceiptMeta,
    deleteWarehouseReceipt,
  } = useAccounting();

  const treeNodes = useMemo(
    () => buildWarehouseTree(warehouses, fabricLabels),
    [warehouses, fabricLabels]
  );
  const flatWarehouses = useMemo(() => flattenWarehouseTree(treeNodes), [treeNodes]);

  // Active receipt being weighed on the scale
  const [activeReceiptId, setActiveReceiptId] = useState<string>(() => {
    const firstOpen = warehouseReceipts.find((r) => r.status === 'open');
    return firstOpen?.id || '';
  });

  // New receipt creation header state
  const [newWarehouseId, setNewWarehouseId] = useState<string>(
    selectedWarehouseId || warehouses[0]?.id || 'wh-main'
  );
  const [newSupplierId, setNewSupplierId] = useState<string>('');
  const [newDate, setNewDate] = useState<string>(getCurrentShamsiDate());
  const [newEntryType, setNewEntryType] = useState<'purchase' | 'production' | 'opening'>('purchase');
  const [newNotes, setNewNotes] = useState<string>('');

  // Scale weighing item form
  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id || '');
  const [packageType, setPackageType] = useState<FabricPackageType | 'carton' | 'unit'>('roll');
  const [packageCount, setPackageCount] = useState<string>('1');
  const [weightInput, setWeightInput] = useState<string>('');
  const [weighMode, setWeighMode] = useState<'gross_tare' | 'direct_net'>('gross_tare');
  const [coreType, setCoreType] = useState<FabricCoreType>('cardboard');
  const [coreWeightInput, setCoreWeightInput] = useState<string>('');
  const [nylonWeightInput, setNylonWeightInput] = useState<string>('');
  const [otherTareInput, setOtherTareInput] = useState<string>('');
  const [colorName, setColorName] = useState<string>('سفید');
  const [colorCode, setColorCode] = useState<string>('#f8fafc');
  const [lotNumber, setLotNumber] = useState<string>('');
  const [autoPrintOnWeigh, setAutoPrintOnWeigh] = useState<boolean>(
    settings.warehouseWorkflow?.autoPrintLabelOnScale ?? true
  );

  // Digital Scale (Web Serial API) state
  const [scaleConnected, setScaleConnected] = useState(false);
  const [scaleLiveWeight, setScaleLiveWeight] = useState<number | null>(null);
  const [scaleBaudRate, setScaleBaudRate] = useState<number>(9600);
  const [scaleStatusText, setScaleStatusText] = useState<string>('آماده ورود دستی یا اتصال باسکول سریال (COM/USB)');
  const serialPortRef = useRef<any>(null);
  const serialReaderRef = useRef<any>(null);
  const weightInputRef = useRef<HTMLInputElement | null>(null);

  // Filters & Modals
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'invoiced'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [printLabels, setPrintLabels] = useState<FabricLabel[] | null>(null);
  const [receiptForInvoice, setReceiptForInvoice] = useState<WarehouseReceipt | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  };

  // Keep selectedProductId valid & auto-adjust packageType when product changes
  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || products[0] || null,
    [products, selectedProductId]
  );

  useEffect(() => {
    if (!selectedProductId && products.length > 0) {
      setSelectedProductId(products[0].id);
    }
  }, [products, selectedProductId]);

  useEffect(() => {
    if (!selectedProduct) return;
    const kind = getProductKind(selectedProduct);
    if (kind === 'yarn') {
      setPackageType('carton');
    } else if (kind === 'fabric') {
      setPackageType(getDefaultFabricPackageType(selectedProduct));
    } else {
      setPackageType('unit');
    }
  }, [selectedProduct?.id]);

  // Cleanup Web Serial port on unmount
  useEffect(() => {
    return () => {
      void disconnectScale();
    };
  }, []);

  const activeReceipt = useMemo(
    () => warehouseReceipts.find((r) => r.id === activeReceiptId) || null,
    [warehouseReceipts, activeReceiptId]
  );

  const parseDecimal = (raw: string): number => {
    const normalized = (raw || '')
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[,،\s]/g, '')
      .replace('/', '.');
    const n = parseFloat(normalized);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  const liveInputKg = parseDecimal(weightInput);
  const liveCoreKg = weighMode === 'gross_tare' && coreType !== 'none' ? parseDecimal(coreWeightInput) : 0;
  const liveNylonKg = weighMode === 'gross_tare' ? parseDecimal(nylonWeightInput) : 0;
  const liveOtherTareKg = weighMode === 'gross_tare' ? parseDecimal(otherTareInput) : 0;
  const liveTotalTareKg = Number((liveCoreKg + liveNylonKg + liveOtherTareKg).toFixed(3));
  const liveNetKg =
    weighMode === 'gross_tare'
      ? Number(Math.max(0, liveInputKg - liveTotalTareKg).toFixed(3))
      : Number(liveInputKg.toFixed(3));

  const previewBarcodeCode = useMemo(() => {
    if (!selectedProduct || isYarnProduct(selectedProduct)) return '';
    return generateStructuredFabricCode({
      productTitle: selectedProduct.title,
      productCode: selectedProduct.code,
      colorName: colorName.trim() || 'سفید',
      weightKg: liveNetKg > 0 ? liveNetKg : 0,
      seq: 1,
    });
  }, [selectedProduct, colorName, liveNetKg]);

  const suppliersSorted = useMemo(() => {
    return [...contacts].sort((a, b) => {
      const aSup = a.type === 'supplier' || a.type === 'both';
      const bSup = b.type === 'supplier' || b.type === 'both';
      if (aSup && !bSup) return -1;
      if (!aSup && bSup) return 1;
      return 0;
    });
  }, [contacts]);

  // Web Serial digital scale connection
  const disconnectScale = async () => {
    try {
      if (serialReaderRef.current) {
        await serialReaderRef.current.cancel();
        serialReaderRef.current = null;
      }
      if (serialPortRef.current) {
        await serialPortRef.current.close();
        serialPortRef.current = null;
      }
    } catch {
      // ignore cleanup errors
    }
    setScaleConnected(false);
    setScaleLiveWeight(null);
    setScaleStatusText('اتصال باسکول قطع شد — ورود مستقیم با کیبورد فعال است.');
  };

  const connectDigitalScale = async () => {
    const navAny = navigator as any;
    if (!navAny?.serial) {
      showNotice(
        'error',
        'مرورگر این دستگاه از پورت سریال مستقیم (Web Serial) پشتیبانی نمی‌کند؛ می‌توانید وزن باسکول را مستقیماً با کیبورد وارد و با Enter ثبت کنید.'
      );
      return;
    }
    try {
      const port = await navAny.serial.requestPort();
      await port.open({ baudRate: scaleBaudRate });
      serialPortRef.current = port;
      setScaleConnected(true);
      setScaleStatusText(`متصل به باسکول دیجیتال (${scaleBaudRate} bps) — در حال خواندن وزن...`);

      const decoder = new TextDecoderStream();
      port.readable.pipeTo(decoder.writable).catch(() => {});
      const reader = decoder.readable.getReader();
      serialReaderRef.current = reader;

      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += value;
          const lines = buffer.split(/[\r\n]+/);
          buffer = lines.pop() || '';
          for (const line of lines) {
            const match = line.match(/([0-9]+(?:\.[0-9]+)?)/);
            if (match) {
              const kg = parseFloat(match[1]);
              if (Number.isFinite(kg) && kg >= 0) {
                setScaleLiveWeight(kg);
                if (kg > 0) {
                  setWeightInput(kg.toFixed(2));
                }
              }
            }
          }
        }
      }
    } catch (err: any) {
      setScaleConnected(false);
      if (err?.name !== 'NotFoundError') {
        showNotice('error', `خطا در اتصال به باسکول: ${err?.message || 'پورت در دسترس نیست.'}`);
      }
    }
  };

  const handleStartNewReceipt = () => {
    const targetWh = newWarehouseId || warehouses[0]?.id || 'wh-main';
    const sup = contacts.find((c) => c.id === newSupplierId);
    const created = createWarehouseReceipt({
      warehouseId: targetWh,
      date: newDate || getCurrentShamsiDate(),
      supplierId: sup?.id,
      supplierName: sup?.name || '',
      entryType: newEntryType,
      notes: newNotes,
      operatorName: currentUser?.fullName || currentUser?.username,
    });
    setActiveReceiptId(created.id);
    setNewNotes('');
    showNotice(
      'success',
      `رسید انبار #${created.receiptNumber} برای «${created.warehousePath}» باز شد. اکنون کالا را روی باسکول قرار داده و وزن را ثبت کنید.`
    );
    setTimeout(() => weightInputRef.current?.focus(), 60);
  };

  const handleWeighAndIssueLabel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      showNotice('error', 'ابتدا کالا را انتخاب کنید (در صورت خالی بودن، از بخش کالاها تعریف نمایید).');
      return;
    }

    const inputKg = parseDecimal(weightInput);
    if (inputKg <= 0) {
      showNotice('error', weighMode === 'gross_tare' ? 'وزن ناخالص روی باسکول را وارد کنید.' : 'وزن معتبر (کیلوگرم) وارد کنید.');
      weightInputRef.current?.focus();
      return;
    }

    const coreKg = weighMode === 'gross_tare' && coreType !== 'none' ? parseDecimal(coreWeightInput) : 0;
    const nylonKg = weighMode === 'gross_tare' ? parseDecimal(nylonWeightInput) : 0;
    const otherTareKg = weighMode === 'gross_tare' ? parseDecimal(otherTareInput) : 0;
    const totalTareKg = Number((coreKg + nylonKg + otherTareKg).toFixed(3));
    const netKg = weighMode === 'gross_tare' ? Number((inputKg - totalTareKg).toFixed(3)) : Number(inputKg.toFixed(3));

    if (netKg <= 0) {
      showNotice(
        'error',
        `مجموع کسر وزن (${totalTareKg.toFixed(2)} kg) از وزن ناخالص (${inputKg.toFixed(2)} kg) بیشتر یا مساوی است. وزن خالص باید مثبت باشد.`
      );
      weightInputRef.current?.focus();
      return;
    }

    // Auto-create an open receipt if none is currently active or active receipt is already invoiced
    let targetReceipt = activeReceipt && activeReceipt.status === 'open' ? activeReceipt : null;
    if (!targetReceipt) {
      const targetWh = newWarehouseId || warehouses[0]?.id || 'wh-main';
      const sup = contacts.find((c) => c.id === newSupplierId);
      targetReceipt = createWarehouseReceipt({
        warehouseId: targetWh,
        date: newDate || getCurrentShamsiDate(),
        supplierId: sup?.id,
        supplierName: sup?.name || '',
        entryType: newEntryType,
        notes: newNotes,
        operatorName: currentUser?.fullName || currentUser?.username,
      });
      setActiveReceiptId(targetReceipt.id);
    }

    const res = addRollToWarehouseReceipt(targetReceipt.id, {
      productId: selectedProduct.id,
      packageType,
      packageCount: packageType === 'roll' || packageType === 'compact' ? 1 : Math.max(1, parseInt(packageCount, 10) || 1),
      weightKg: netKg,
      grossWeightKg: weighMode === 'gross_tare' && totalTareKg > 0 ? Number(inputKg.toFixed(3)) : undefined,
      coreWeightKg: coreKg > 0 ? coreKg : undefined,
      nylonWeightKg: nylonKg > 0 ? nylonKg : undefined,
      otherTareWeightKg: otherTareKg > 0 ? otherTareKg : undefined,
      tareWeightKg: totalTareKg > 0 ? totalTareKg : undefined,
      coreType: weighMode === 'gross_tare' && coreKg > 0 ? coreType : undefined,
      colorName: isYarnProduct(selectedProduct) ? undefined : colorName.trim() || 'سفید',
      colorCode: isYarnProduct(selectedProduct) ? undefined : colorCode,
      lotNumber: lotNumber.trim() || undefined,
    });

    if (!res.success) {
      showNotice('error', res.message || 'خطا در ثبت توزین.');
      return;
    }

    setWeightInput('');
    if (res.label) {
      const tareNote = totalTareKg > 0 ? ` (ناخالص ${inputKg.toFixed(2)} − کسر ${totalTareKg.toFixed(2)})` : '';
      showNotice(
        'success',
        `وزن خالص ${netKg.toFixed(2)} کیلوگرم${tareNote} ثبت شد و بارکد «${res.label.qrCode}» برای انبار «${targetReceipt.warehousePath}» صادر گردید.`
      );
      if (autoPrintOnWeigh) {
        setPrintLabels([res.label]);
      }
    } else {
      showNotice(
        'success',
        `ردیف ${selectedProduct.title} (خالص ${netKg.toFixed(2)} کیلوگرم) در رسید انبار #${targetReceipt.receiptNumber} ثبت شد.`
      );
    }

    setTimeout(() => {
      weightInputRef.current?.focus();
    }, 50);
  };

  const handlePrintReceiptLabels = (receipt: WarehouseReceipt) => {
    const labelIds = new Set(receipt.items.map((i) => i.labelId).filter(Boolean) as string[]);
    const matched = fabricLabels.filter((l) => labelIds.has(l.id) || l.receiptId === receipt.id);
    if (matched.length === 0) {
      showNotice('error', 'برای این رسید هنوز لیبل QR صادر نشده است.');
      return;
    }
    setPrintLabels(matched);
  };

  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return warehouseReceipts.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q) {
        const hay = `${r.receiptNumber} ${r.warehousePath} ${r.supplierName || ''} ${r.notes || ''} ${r.items.map((i) => `${i.productTitle} ${i.qrCode || ''}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [warehouseReceipts, statusFilter, searchQuery]);

  const openReceiptsCount = warehouseReceipts.filter((r) => r.status === 'open').length;
  const totalWeighedItems = warehouseReceipts.reduce((s, r) => s + r.items.length, 0);
  const totalWeighedKg = warehouseReceipts.reduce(
    (s, r) => s + r.items.reduce((acc, it) => acc + (Number(it.weightKg) || 0), 0),
    0
  );

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div>
          <h3 className="font-bold text-[#171717] text-sm sm:text-base flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#0F5C52]" />
            <span>رسید انبار، ایستگاه باسکول و صدور آنی لیبل</span>
          </h3>
          <p className="text-[11px] text-[#5C5C57] mt-0.5">
            انتخاب انبار مقصد ← توزین روی باسکول و صدور فوری لیبل QR ← تبدیل مستقیم رسید به فاکتور خرید
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {scaleConnected ? (
            <button
              type="button"
              onClick={() => void disconnectScale()}
              className="px-3 py-1.5 bg-[#FEF2F2] hover:bg-red-100 text-[#B91C1C] border border-[#FECACA] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Unplug className="w-3.5 h-3.5" />
              <span>قطع اتصال باسکول</span>
            </button>
          ) : (
            <div className="flex items-center gap-1">
              <select
                value={scaleBaudRate}
                onChange={(e) => setScaleBaudRate(Number(e.target.value))}
                className="bg-white border border-[#E5E5DF] rounded-lg px-2 py-1.5 text-[11px] font-mono text-[#5C5C57]"
                title="سرعت پورت سریال باسکول (Baud Rate)"
              >
                <option value={9600}>9600</option>
                <option value={4800}>4800</option>
                <option value={19200}>19200</option>
              </select>
              <button
                type="button"
                onClick={() => void connectDigitalScale()}
                className="px-3 py-1.5 bg-white hover:bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <Plug className="w-3.5 h-3.5" />
                <span>اتصال به باسکول (COM/USB)</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleStartNewReceipt}
            className="px-3.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <Plus className="w-4 h-4" />
            <span>رسید انبار جدید</span>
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

      {/* KPI Strip */}
      <div className="bg-white border border-[#E5E5DF] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#EFEFEA] text-xs">
        <div className="px-4 py-3">
          <span className="text-[11px] text-[#8A8A82] block">رسیدهای باز (در انتظار فاکتور خرید)</span>
          <span className="font-bold text-base text-[#B45309] font-mono tabular-nums mt-0.5 block">
            {openReceiptsCount} رسید
          </span>
        </div>
        <div className="px-4 py-3">
          <span className="text-[11px] text-[#8A8A82] block">تعداد کل ردیف / طاقه رسیدشده</span>
          <span className="font-bold text-base text-[#171717] font-mono tabular-nums mt-0.5 block">
            {totalWeighedItems} ردیف
          </span>
        </div>
        <div className="px-4 py-3">
          <span className="text-[11px] text-[#8A8A82] block">مجموع وزن رسیدشده در انبارها</span>
          <span className="font-bold text-base text-[#0F5C52] font-mono tabular-nums mt-0.5 block">
            {totalWeighedKg.toFixed(2)} کیلوگرم
          </span>
        </div>
        <div className="px-4 py-3">
          <span className="text-[11px] text-[#8A8A82] block">وضعیت ایستگاه باسکول</span>
          <span className={`font-semibold text-xs mt-0.5 block truncate ${scaleConnected ? 'text-[#15803D]' : 'text-[#5C5C57]'}`}>
            {scaleConnected && scaleLiveWeight !== null
              ? `متصل · خوانش زنده: ${scaleLiveWeight.toFixed(2)} kg`
              : scaleStatusText}
          </span>
        </div>
      </div>

      {/* LIVE SCALE & ACTIVE RECEIPT WORKSTATION */}
      <div className="bg-white rounded-xl border border-[#C6E2DC] overflow-hidden shadow-2xs">
        <div className="px-4 py-3 bg-[#ECF5F3]/70 border-b border-[#C6E2DC] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArrowDownToLine className="w-4 h-4 text-[#0F5C52]" />
            <span className="font-bold text-xs sm:text-sm text-[#0F5C52]">
              {activeReceipt
                ? `رسید انبار فعال #${activeReceipt.receiptNumber} (${activeReceipt.status === 'open' ? 'باز و آماده توزین' : `فاکتور خرید #${activeReceipt.purchaseInvoiceNumber}`})`
                : 'ایستگاه توزین فوری روی باسکول (با اولین توزین، رسید انبار خودکار باز می‌شود)'}
            </span>
          </div>

          {activeReceipt && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => handlePrintReceiptLabels(activeReceipt)}
                className="px-2.5 py-1.5 bg-white hover:bg-[#F7F7F5] text-[#171717] border border-[#D4D4CC] rounded-lg text-[11px] font-semibold flex items-center gap-1"
              >
                <Printer className="w-3.5 h-3.5 text-[#0F5C52]" />
                <span>چاپ لیبل‌های رسید ({activeReceipt.items.filter((i) => i.labelId).length})</span>
              </button>
              {activeReceipt.status === 'open' && activeReceipt.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setReceiptForInvoice(activeReceipt)}
                  className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>صدور فاکتور خرید از این رسید</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="p-4 space-y-4 text-xs">
          {/* Receipt Header: Warehouse Selection (Mandatory) + Supplier + Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[#FBFBF9] p-3 rounded-xl border border-[#EFEFEA]">
            <div>
              <label className="ledger-label flex items-center gap-1">
                <WarehouseIcon className="w-3.5 h-3.5 text-[#0F5C52]" />
                <span>انتخاب انبار مقصد *</span>
              </label>
              <select
                value={activeReceipt ? activeReceipt.warehouseId : newWarehouseId}
                disabled={activeReceipt?.status === 'invoiced'}
                onChange={(e) => {
                  const whId = e.target.value;
                  setNewWarehouseId(whId);
                  if (activeReceipt && activeReceipt.status === 'open') {
                    updateWarehouseReceiptMeta(activeReceipt.id, { warehouseId: whId });
                  }
                }}
                className="ledger-input font-semibold"
              >
                {flatWarehouses.map((n) => (
                  <option key={n.warehouse.id} value={n.warehouse.id}>
                    {'— '.repeat(n.depth)}
                    {n.warehouse.name} ({n.warehouse.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="ledger-label">تامین‌کننده / فروشنده</label>
              <select
                value={activeReceipt ? activeReceipt.supplierId || '' : newSupplierId}
                disabled={activeReceipt?.status === 'invoiced'}
                onChange={(e) => {
                  const supId = e.target.value;
                  const sup = contacts.find((c) => c.id === supId);
                  setNewSupplierId(supId);
                  if (activeReceipt && activeReceipt.status === 'open') {
                    updateWarehouseReceiptMeta(activeReceipt.id, {
                      supplierId: sup?.id || '',
                      supplierName: sup?.name || '',
                    });
                  }
                }}
                className="ledger-input font-medium"
              >
                <option value="">-- انتخاب تامین‌کننده (اختیاری) --</option>
                {suppliersSorted.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.companyName ? `(${c.companyName})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="ledger-label">تاریخ رسید (شمسی)</label>
              <ShamsiDateInput
                value={activeReceipt ? activeReceipt.date : newDate}
                disabled={activeReceipt?.status === 'invoiced'}
                onChange={(val) => {
                  setNewDate(val);
                  if (activeReceipt && activeReceipt.status === 'open') {
                    updateWarehouseReceiptMeta(activeReceipt.id, { date: val });
                  }
                }}
                className="ledger-input font-mono text-center font-bold"
              />
            </div>

            <div>
              <label className="ledger-label">نوع ورود به انبار</label>
              <select
                value={activeReceipt ? activeReceipt.entryType : newEntryType}
                disabled={activeReceipt?.status === 'invoiced'}
                onChange={(e) => {
                  const et = e.target.value as 'purchase' | 'production' | 'opening';
                  setNewEntryType(et);
                  if (activeReceipt && activeReceipt.status === 'open') {
                    updateWarehouseReceiptMeta(activeReceipt.id, { entryType: et });
                  }
                }}
                className="ledger-input"
              >
                <option value="purchase">رسید خرید (مبنای فاکتور خرید)</option>
                <option value="production">رسید تولید / بافندگی / رنگرزی</option>
                <option value="opening">رسید اول دوره انبار</option>
              </select>
            </div>
          </div>

          {/* Scale Weighing Form (Instant Label Generation) */}
          {(!activeReceipt || activeReceipt.status === 'open') && (
            <form onSubmit={handleWeighAndIssueLabel} className="space-y-3 border border-[#E5E5DF] rounded-xl p-3.5 bg-white">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                <div className="lg:col-span-4">
                  <label className="ledger-label">۱. انتخاب کالا (پارچه / نخ) *</label>
                  <select
                    value={selectedProduct?.id || ''}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="ledger-input font-semibold"
                    required
                  >
                    {products.length === 0 ? (
                      <option value="">ابتدا در منوی کالاها، کالا تعریف کنید</option>
                    ) : (
                      products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({p.code}) — {getProductDisplayUnit(p)}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="lg:col-span-3">
                  <label className="ledger-label">۲. نوع بسته‌بندی</label>
                  {selectedProduct && isYarnProduct(selectedProduct) ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg py-2 text-center font-bold">
                        کارتن
                      </div>
                      <input
                        type="number"
                        min={1}
                        value={packageCount}
                        onChange={(e) => setPackageCount(e.target.value)}
                        placeholder="تعداد کارتن"
                        className="ledger-input font-mono text-center font-bold"
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFEFEA] rounded-xl">
                      <button
                        type="button"
                        onClick={() => setPackageType('roll')}
                        className={`py-1.5 rounded-lg font-bold transition ${
                          packageType === 'roll'
                            ? 'bg-[#0F5C52] text-white'
                            : 'text-[#5C5C57] hover:text-[#171717]'
                        }`}
                      >
                        طاقه
                      </button>
                      <button
                        type="button"
                        onClick={() => setPackageType('compact')}
                        className={`py-1.5 rounded-lg font-bold transition ${
                          packageType === 'compact'
                            ? 'bg-[#0F5C52] text-white'
                            : 'text-[#5C5C57] hover:text-[#171717]'
                        }`}
                      >
                        کامپکت
                      </button>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-3">
                  <label className="ledger-label flex items-center justify-between">
                    <span>
                      {weighMode === 'gross_tare' ? '۳. وزن ناخالص روی باسکول (kg) *' : '۳. وزن خالص (kg) *'}
                    </span>
                    {scaleConnected && scaleLiveWeight !== null && (
                      <span className="text-[10px] font-mono text-[#15803D] font-bold">
                        زنده: {scaleLiveWeight.toFixed(2)} kg
                      </span>
                    )}
                  </label>
                  <input
                    ref={weightInputRef}
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value)}
                    placeholder={weighMode === 'gross_tare' ? 'مثلاً: 26.20' : 'مثلاً: 25.00'}
                    className="w-full bg-[#ECF5F3]/50 border-2 border-[#0F5C52]/40 focus:border-[#0F5C52] rounded-xl px-3 py-2 text-base font-mono font-black text-center text-[#0F5C52] outline-hidden"
                    required
                  />
                </div>

                <div className="lg:col-span-2">
                  <button
                    type="submit"
                    className="w-full py-2.5 px-3 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-bold flex items-center justify-center gap-1.5 transition"
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span>ثبت و صدور لیبل</span>
                  </button>
                </div>
              </div>

              {/* Gross / Tare Deduction Box (Core Wood/Cardboard + Nylon + Other) */}
              <div className="p-3 rounded-xl bg-[#FBFBF9] border border-[#E5E5DF] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center p-0.5 bg-[#EFEFEA] rounded-lg gap-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setWeighMode('gross_tare')}
                      className={`px-2.5 py-1 rounded-md font-bold transition ${
                        weighMode === 'gross_tare'
                          ? 'bg-white text-[#0F5C52] shadow-2xs'
                          : 'text-[#5C5C57] hover:text-[#171717]'
                      }`}
                    >
                      کسر ناخالص (چوب / کاغذ / نایلون)
                    </button>
                    <button
                      type="button"
                      onClick={() => setWeighMode('direct_net')}
                      className={`px-2.5 py-1 rounded-md font-bold transition ${
                        weighMode === 'direct_net'
                          ? 'bg-white text-[#0F5C52] shadow-2xs'
                          : 'text-[#5C5C57] hover:text-[#171717]'
                      }`}
                    >
                      وزن خالص مستقیم
                    </button>
                  </div>

                  {previewBarcodeCode && (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-[#5C5C57]">پیش‌نمایش بارکد/ارجاع:</span>
                      <span
                        dir="ltr"
                        className="px-2 py-0.5 rounded-md bg-[#ECF5F3] border border-[#C6E2DC] text-[#0B463E] font-mono font-black"
                      >
                        {previewBarcodeCode}
                      </span>
                    </div>
                  )}
                </div>

                {weighMode === 'gross_tare' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end text-xs">
                    <div className="lg:col-span-3">
                      <label className="text-[10.5px] font-semibold text-[#5C5C57] block mb-1">
                        نوع مغزی داخل طاقه
                      </label>
                      <select
                        value={coreType}
                        onChange={(e) => {
                          const t = e.target.value as FabricCoreType;
                          setCoreType(t);
                          if (t === 'none') {
                            setCoreWeightInput('');
                          }
                        }}
                        className="ledger-input py-1.5 text-xs bg-white"
                      >
                        {CORE_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="lg:col-span-3">
                      <label className="text-[10.5px] font-semibold text-[#5C5C57] block mb-1">
                        وزن {CORE_TYPE_LABELS[coreType]} (kg)
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          disabled={coreType === 'none'}
                          value={coreType === 'none' ? '0' : coreWeightInput}
                          onChange={(e) => setCoreWeightInput(e.target.value)}
                          placeholder="مثلاً 0.8"
                          className="ledger-input py-1.5 font-mono text-center bg-white disabled:opacity-50"
                        />
                        <div className="flex gap-0.5 shrink-0">
                          {['0.5', '1'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              disabled={coreType === 'none'}
                              onClick={() => setCoreWeightInput(preset)}
                              className="px-1.5 py-1.5 rounded bg-white hover:bg-[#ECF5F3] border border-[#D4D4CC] text-[10px] font-mono font-bold text-[#0F5C52] disabled:opacity-40"
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-3">
                      <label className="text-[10.5px] font-semibold text-[#5C5C57] block mb-1">
                        وزن نایلون / بسته‌بندی (kg)
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          value={nylonWeightInput}
                          onChange={(e) => setNylonWeightInput(e.target.value)}
                          placeholder="مثلاً 0.15"
                          className="ledger-input py-1.5 font-mono text-center bg-white"
                        />
                        <div className="flex gap-0.5 shrink-0">
                          {['0.1', '0.2'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setNylonWeightInput(preset)}
                              className="px-1.5 py-1.5 rounded bg-white hover:bg-[#ECF5F3] border border-[#D4D4CC] text-[10px] font-mono font-bold text-[#0F5C52]"
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-3">
                      <label className="text-[10.5px] font-semibold text-[#5C5C57] block mb-1">
                        سایر کسورات (اختیاری - kg)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        value={otherTareInput}
                        onChange={(e) => setOtherTareInput(e.target.value)}
                        placeholder="0"
                        className="ledger-input py-1.5 font-mono text-center bg-white"
                      />
                    </div>
                  </div>
                )}

                {weighMode === 'gross_tare' && (liveInputKg > 0 || liveTotalTareKg > 0) && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[11.5px] font-semibold ${
                      liveInputKg > 0 && liveNetKg <= 0
                        ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                        : 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0B463E]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>ناخالص: <strong className="font-mono" dir="ltr">{liveInputKg.toFixed(2)} kg</strong></span>
                      <span>−</span>
                      <span>
                        کسر کل:{' '}
                        <strong className="font-mono" dir="ltr">{liveTotalTareKg.toFixed(2)} kg</strong>
                        {(liveCoreKg > 0 || liveNylonKg > 0 || liveOtherTareKg > 0) && (
                          <span className="text-[10.5px] opacity-80 mr-1">
                            ({[
                              liveCoreKg > 0 ? `${CORE_TYPE_LABELS[coreType]} ${liveCoreKg.toFixed(2)}` : '',
                              liveNylonKg > 0 ? `نایلون ${liveNylonKg.toFixed(2)}` : '',
                              liveOtherTareKg > 0 ? `سایر ${liveOtherTareKg.toFixed(2)}` : '',
                            ].filter(Boolean).join(' + ')})
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="text-xs sm:text-sm font-black">
                      وزن خالص ثبت‌شده:{' '}
                      <span className="font-mono" dir="ltr">
                        {liveInputKg > 0 ? liveNetKg.toFixed(2) : '0.00'} kg
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Color + Lot + Auto-Print Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#EFEFEA]">
                {(!selectedProduct || !isYarnProduct(selectedProduct)) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#5C5C57]">رنگ:</span>
                    {COMMON_FABRIC_COLORS.slice(0, 8).map((c) => (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => {
                          setColorName(c.name);
                          setColorCode(c.hex);
                        }}
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-medium flex items-center gap-1 transition ${
                          colorName === c.name
                            ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                            : 'bg-white text-[#5C5C57] border-[#E5E5DF]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/15"
                          style={{ backgroundColor: c.hex }}
                        />
                        <span>{c.name}</span>
                      </button>
                    ))}
                    <input
                      type="text"
                      value={colorName}
                      onChange={(e) => setColorName(e.target.value)}
                      placeholder="نام رنگ دلخواه..."
                      className="border border-[#D4D4CC] rounded-lg px-2 py-1 text-[11px] w-28"
                    />
                    <input
                      type="text"
                      value={lotNumber}
                      onChange={(e) => setLotNumber(e.target.value)}
                      placeholder="پارت / بچ..."
                      className="border border-[#D4D4CC] rounded-lg px-2 py-1 text-[11px] font-mono w-24"
                    />
                  </div>
                )}

                <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-[#0F5C52]">
                  <input
                    type="checkbox"
                    checked={autoPrintOnWeigh}
                    onChange={(e) => setAutoPrintOnWeigh(e.target.checked)}
                    className="accent-[#0F5C52]"
                  />
                  <span>باز شدن آنی پنجره چاپ لیبل پس از هر توزین</span>
                </label>
              </div>
            </form>
          )}

          {/* Active Receipt Weighed Rolls Table */}
          {activeReceipt && (
            <div className="border border-[#E5E5DF] rounded-xl overflow-hidden">
              <div className="px-3.5 py-2 bg-[#FBFBF9] border-b border-[#EFEFEA] flex items-center justify-between text-xs">
                <span className="font-bold text-[#171717] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#0F5C52]" />
                  <span>
                    اقلام توزین‌شده در رسید #{activeReceipt.receiptNumber} ({activeReceipt.items.length} ردیف — مجموع{' '}
                    {activeReceipt.items.reduce((s, i) => s + (Number(i.weightKg) || 0), 0).toFixed(2)} کیلوگرم)
                  </span>
                </span>
                <span className="text-[11px] text-[#5C5C57]">
                  انبار: <strong>{activeReceipt.warehousePath}</strong>
                </span>
              </div>

              <PinchZoomReportWrapper contentMinWidth={680}>
                <table className="w-full text-right text-xs">
                  <thead className="bg-[#F7F7F5] text-[#5C5C57] border-b border-[#EFEFEA]">
                    <tr>
                      <th className="py-2 px-2.5 text-center w-9">#</th>
                      <th className="py-2 px-2.5 font-mono">کد QR لیبل</th>
                      <th className="py-2 px-2.5">نام کالا</th>
                      <th className="py-2 px-2.5 text-center">بسته‌بندی</th>
                      <th className="py-2 px-2.5">رنگ / پارت</th>
                      <th className="py-2 px-2.5 text-left">وزن (کیلوگرم)</th>
                      <th className="py-2 px-2.5 text-center">ساعت توزین</th>
                      <th className="py-2 px-2.5 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFEFEA]">
                    {activeReceipt.items.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-7 text-center text-[#8A8A82]">
                          طاقه یا کالا را روی باسکول قرار دهید و وزن را ثبت کنید تا لیبل QR درجا صادر شود.
                        </td>
                      </tr>
                    ) : (
                      activeReceipt.items.map((item, idx) => {
                        const pkgLabel =
                          item.packageType === 'roll'
                            ? 'طاقه'
                            : item.packageType === 'compact'
                            ? 'کامپکت'
                            : item.packageType === 'carton'
                            ? `${item.packageCount} کارتن`
                            : `${item.packageCount} واحد`;
                        return (
                          <tr key={item.id} className="hover:bg-[#FBFBF9]">
                            <td className="py-2 px-2.5 text-center font-mono text-[#8A8A82]">
                              {activeReceipt.items.length - idx}
                            </td>
                            <td className="py-2 px-2.5 font-mono font-bold text-[#0F5C52]" dir="ltr">
                              {item.qrCode || 'بدون لیبل'}
                            </td>
                            <td className="py-2 px-2.5 font-semibold text-[#171717]">
                              {item.productTitle}
                            </td>
                            <td className="py-2 px-2.5 text-center">{pkgLabel}</td>
                            <td className="py-2 px-2.5 text-[#5C5C57]">
                              {item.colorName || '-'}
                              {item.lotNumber ? ` · پارت ${item.lotNumber}` : ''}
                            </td>
                            <td className="py-2 px-2.5 text-left font-mono font-bold text-[#171717] tabular-nums">
                              <div className="text-[#0F5C52]">{Number(item.weightKg).toFixed(2)} kg</div>
                              {item.grossWeightKg && item.tareWeightKg ? (
                                <div className="text-[10px] font-sans font-normal text-[#8A8A82]">
                                  ناخالص {Number(item.grossWeightKg).toFixed(2)} · کسر {Number(item.tareWeightKg).toFixed(2)}
                                </div>
                              ) : null}
                            </td>
                            <td className="py-2 px-2.5 text-center font-mono text-[#8A8A82]">
                              {item.weighedAt || '-'}
                            </td>
                            <td className="py-2 px-2.5 text-center">
                              <div className="flex items-center justify-center gap-1">
                                {item.labelId && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const lbl = fabricLabels.find((l) => l.id === item.labelId);
                                      if (lbl) setPrintLabels([lbl]);
                                    }}
                                    title="چاپ لیبل این طاقه"
                                    className="p-1 text-[#0F5C52] hover:bg-[#ECF5F3] rounded"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {activeReceipt.status === 'open' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!removeItemFromWarehouseReceipt(activeReceipt.id, item.id)) {
                                        showNotice('error', 'این ردیف قابل حذف نیست (ممکن است در حواله خروج استفاده شده باشد).');
                                      }
                                    }}
                                    title="حذف ردیف از رسید"
                                    className="p-1 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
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
          )}
        </div>
      </div>

      {/* ALL WAREHOUSE RECEIPTS ARCHIVE */}
      <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
        <div className="p-3 border-b border-[#EFEFEA] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="inline-flex items-center p-0.5 bg-[#EFEFEA] rounded-lg gap-0.5">
            {([
              { id: 'all', label: `همه رسیدها (${warehouseReceipts.length})` },
              { id: 'open', label: `در انتظار فاکتور خرید (${openReceiptsCount})` },
              {
                id: 'invoiced',
                label: `فاکتور شده (${warehouseReceipts.filter((r) => r.status === 'invoiced').length})`,
              },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md font-semibold transition ${
                  statusFilter === tab.id ? 'bg-white text-[#171717] shadow-2xs' : 'text-[#5C5C57]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی شماره رسید، انبار، تامین‌کننده..."
              className="w-full bg-[#FBFBF9] border border-[#D4D4CC] rounded-lg pr-8 pl-2.5 py-1.5 text-xs outline-hidden focus:border-[#0F5C52]"
            />
          </div>
        </div>

        <PinchZoomReportWrapper contentMinWidth={760}>
          <table className="w-full text-right text-xs">
            <thead className="bg-[#FBFBF9] text-[#5C5C57] border-b border-[#EFEFEA] font-semibold">
              <tr>
                <th className="p-3 font-mono">شماره رسید</th>
                <th className="p-3 font-mono">تاریخ</th>
                <th className="p-3">انبار مقصد</th>
                <th className="p-3">تامین‌کننده</th>
                <th className="p-3 text-center">تعداد ردیف/طاقه</th>
                <th className="p-3 text-left">وزن کل (kg)</th>
                <th className="p-3">وضعیت فاکتور خرید</th>
                <th className="p-3 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEA]">
              {filteredReceipts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-[#8A8A82]">
                    هنوز رسید انباری ثبت نشده است. با توزین کالا روی باسکول در بخش بالا، اولین رسید انبار ایجاد می‌شود.
                  </td>
                </tr>
              ) : (
                filteredReceipts.map((rcp) => {
                  const totalKg = rcp.items.reduce((s, it) => s + (Number(it.weightKg) || 0), 0);
                  const isSelected = rcp.id === activeReceiptId;
                  return (
                    <tr
                      key={rcp.id}
                      className={`hover:bg-[#FBFBF9] transition ${isSelected ? 'bg-[#ECF5F3]/40' : ''}`}
                    >
                      <td className="p-3 font-mono font-bold text-[#171717]">#{rcp.receiptNumber}</td>
                      <td className="p-3 font-mono text-[#5C5C57]">{rcp.date}</td>
                      <td className="p-3 font-semibold text-[#171717]">
                        {rcp.warehousePath || getWarehouseFullPath(rcp.warehouseId, warehouses)}
                      </td>
                      <td className="p-3 text-[#5C5C57]">{rcp.supplierName || '—'}</td>
                      <td className="p-3 text-center font-mono font-bold">{rcp.items.length}</td>
                      <td className="p-3 text-left font-mono font-bold text-[#0F5C52] tabular-nums">
                        {totalKg.toFixed(2)} kg
                      </td>
                      <td className="p-3">
                        {rcp.status === 'invoiced' ? (
                          <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>فاکتور خرید #{rcp.purchaseInvoiceNumber}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#B45309] font-semibold">
                            <Package className="w-3.5 h-3.5" />
                            <span>در انتظار فاکتور خرید</span>
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setActiveReceiptId(rcp.id)}
                            className="px-2 py-1 bg-white hover:bg-[#EFEFEA] border border-[#D4D4CC] rounded-lg text-[11px] font-semibold"
                          >
                            {rcp.status === 'open' ? 'توزین / ویرایش' : 'مشاهده'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintReceiptLabels(rcp)}
                            title="چاپ لیبل‌های این رسید"
                            className="p-1.5 text-[#5C5C57] hover:text-[#0F5C52] hover:bg-[#ECF5F3] rounded-lg"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {rcp.status === 'open' && rcp.items.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setReceiptForInvoice(rcp)}
                              className="px-2.5 py-1 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-[11px] font-bold flex items-center gap-1"
                            >
                              <Receipt className="w-3 h-3" />
                              <span>صدور فاکتور خرید</span>
                            </button>
                          )}
                          {rcp.status === 'open' && (
                            <button
                              type="button"
                              onClick={() => {
                                const res = deleteWarehouseReceipt(rcp.id);
                                if (!res.success) {
                                  showNotice('error', res.message || 'خطا در حذف رسید');
                                } else {
                                  if (activeReceiptId === rcp.id) setActiveReceiptId('');
                                  showNotice('success', `رسید انبار #${rcp.receiptNumber} حذف شد.`);
                                }
                              }}
                              title="حذف رسید"
                              className="p-1.5 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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

      {/* Label Print Modal */}
      {printLabels && (
        <FabricLabelPrintModal labels={printLabels} onClose={() => setPrintLabels(null)} />
      )}

      {/* Purchase Invoice Modal Pre-filled from Warehouse Receipt */}
      {receiptForInvoice && (
        <InvoiceModal
          initialType="purchase"
          prefillFromReceipt={receiptForInvoice}
          onClose={() => setReceiptForInvoice(null)}
        />
      )}
    </div>
  );
};
