import React, { useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { useAccounting } from '../../context/AccountingContext';
import { DispatchOrder, FabricLabel, FabricPackageType, Invoice } from '../../types/accounting';
import {
  buildWarehouseTree,
  COMMON_FABRIC_COLORS,
  flattenWarehouseTree,
  getWarehouseFullPath,
} from '../../utils/warehouseUtils';
import { formatCurrency, getCurrentShamsiDate } from '../../utils/dateUtils';
import { QrScannerModal } from './QrScannerModal';
import { BijakPrintModal } from './BijakPrintModal';
import { InvoicePrintModal } from '../invoices/InvoicePrintModal';
import { InvoiceModal } from '../invoices/InvoiceModal';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import { exportStructuredPdf } from '../../utils/reportExportUtils';
import {
  ClipboardList,
  Plus,
  QrCode,
  Printer,
  Send,
  FileCheck2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Warehouse as WarehouseIcon,
  UserCheck,
  X,
  Bot,
  Search,
  Check,
  Camera,
  ScanLine,
  ArrowRight,
  ListChecks,
  Sparkles,
  PackageCheck,
  Receipt,
  MessageSquare,
} from 'lucide-react';

interface DraftDispatchLine {
  id: string;
  productId: string;
  colorName: string;
  packageType: FabricPackageType | 'any';
  requestedCount: number;
  unitPrice: number;
  taxPercent: number;
  discountPercent: number;
  preferredWarehouseId: string;
}

export const DispatchOrdersView: React.FC = () => {
  const {
    settings,
    contacts,
    products,
    warehouses,
    fabricLabels,
    invoices,
    dispatchOrders,
    createDispatchOrder,
    deleteDispatchOrder,
    scanLabelForDispatch,
    unscanLabelFromDispatch,
    finalizeWarehouseDispatch,
    issueFinalInvoiceFromDispatch,
    resendBijakToWarehouseBot,
    resendFinalizedExitToFactoryBot,
    resendInvoiceToCustomerBot,
  } = useAccounting();

  const [roleView, setRoleView] = useState<'employer' | 'warehouse'>('employer');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'ready' | 'invoiced'>('all');
  const [listSearch, setListSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    () => dispatchOrders[0]?.id || null
  );
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  // Inside selected dispatch order workspace:
  const [pickingMode, setPickingMode] = useState<'select' | 'scan'>('select');
  const [activeLineFilterId, setActiveLineFilterId] = useState<string | null>(null);
  const [barcodeSearch, setBarcodeSearch] = useState('');
  const [scanInputCode, setScanInputCode] = useState('');
  const [inlineFeedback, setInlineFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Inline camera scanner state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  // Warehouse finalize fields
  const [clerkName, setClerkName] = useState('انباردار شیفت');
  const [warehouseNotes, setWarehouseNotes] = useState('');

  // Modals
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [scannerOrder, setScannerOrder] = useState<DispatchOrder | null>(null);
  const [printBijakOrder, setPrintBijakOrder] = useState<DispatchOrder | null>(null);
  const [printBijakMode, setPrintBijakMode] = useState<'blind' | 'priced'>('blind');
  const [printInvoiceObj, setPrintInvoiceObj] = useState<Invoice | null>(null);
  const [invoiceModalDispatch, setInvoiceModalDispatch] = useState<DispatchOrder | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const treeNodes = useMemo(
    () => buildWarehouseTree(warehouses, fabricLabels),
    [warehouses, fabricLabels]
  );
  const flatWarehouses = useMemo(() => flattenWarehouseTree(treeNodes), [treeNodes]);

  const customers = useMemo(
    () => contacts.filter((c) => c.type === 'customer' || c.type === 'both' || !c.type),
    [contacts]
  );

  const [formHeader, setFormHeader] = useState({
    contactId: customers[0]?.id || '',
    date: getCurrentShamsiDate(),
    notes: '',
    autoIssueInvoiceOnFinalize: true,
    sendToWarehouseBot: true,
  });

  const [draftLines, setDraftLines] = useState<DraftDispatchLine[]>([
    {
      id: 'dl-1',
      productId: products[0]?.id || '',
      colorName: '',
      packageType: 'roll',
      requestedCount: 5,
      unitPrice: products[0]?.salePrice || 0,
      taxPercent: settings.enableTax ? settings.taxRate || 0 : 0,
      discountPercent: 0,
      preferredWarehouseId: '',
    },
  ]);

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  // Stop camera if switching away from scan tab or switching selected order
  useEffect(() => {
    if (pickingMode !== 'scan') {
      stopCamera();
    }
  }, [pickingMode, selectedOrderId]);

  // Keep selectedOrderId synchronized if orders change
  useEffect(() => {
    if (selectedOrderId && !dispatchOrders.some((d) => d.id === selectedOrderId)) {
      setSelectedOrderId(dispatchOrders[0]?.id || null);
      setMobileShowDetail(false);
    } else if (!selectedOrderId && dispatchOrders.length > 0) {
      setSelectedOrderId(dispatchOrders[0].id);
    }
  }, [dispatchOrders, selectedOrderId]);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  };

  const showInline = (type: 'success' | 'error', text: string) => {
    setInlineFeedback({ type, text });
    setTimeout(() => setInlineFeedback(null), 3500);
  };

  const openCreateModal = () => {
    const firstProd = products[0];
    setFormHeader({
      contactId: customers[0]?.id || contacts[0]?.id || '',
      date: getCurrentShamsiDate(),
      notes: '',
      autoIssueInvoiceOnFinalize: true,
      sendToWarehouseBot: true,
    });
    setDraftLines([
      {
        id: `dl-${Date.now()}`,
        productId: firstProd?.id || '',
        colorName: '',
        packageType: 'roll',
        requestedCount: 1,
        unitPrice: firstProd?.salePrice || 0,
        taxPercent: settings.enableTax ? settings.taxRate || 0 : 0,
        discountPercent: 0,
        preferredWarehouseId: '',
      },
    ]);
    setCreateModalOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formHeader.contactId) {
      showNotice('error', 'لطفاً مشتری را انتخاب کنید.');
      return;
    }
    const validLines = draftLines.filter((l) => l.productId && l.requestedCount > 0);
    if (validLines.length === 0) {
      showNotice('error', 'حداقل یک ردیف پارچه با تعداد طاقه معتبر وارد کنید.');
      return;
    }

    setSubmitting(true);
    try {
      const { order, botResults } = await createDispatchOrder({
        contactId: formHeader.contactId,
        date: formHeader.date,
        notes: formHeader.notes.trim() || undefined,
        autoIssueInvoiceOnFinalize: formHeader.autoIssueInvoiceOnFinalize,
        sendToWarehouseBot: formHeader.sendToWarehouseBot,
        lines: validLines.map((l) => {
          const p = products.find((x) => x.id === l.productId);
          return {
            productId: l.productId,
            productCode: p?.code,
            productTitle: p?.title || 'پارچه',
            colorName: l.colorName.trim() || undefined,
            packageType: l.packageType,
            requestedCount: Number(l.requestedCount),
            unitPrice: Number(l.unitPrice) || 0,
            taxPercent: Number(l.taxPercent) || 0,
            discountPercent: Number(l.discountPercent) || 0,
            preferredWarehouseId: l.preferredWarehouseId || undefined,
          };
        }),
      });

      setCreateModalOpen(false);
      setSelectedOrderId(order.id);
      setMobileShowDetail(true);
      setActiveLineFilterId(null);

      const sentBots = botResults.filter((r) => r.success).length;
      showNotice(
        'success',
        `حواله خروج #${order.dispatchNumber} ثبت شد و بیجک آن آماده انتخاب بارکد یا اسکن است${
          sentBots > 0 ? ` (${sentBots} پیام به گروه انبار ارسال شد)` : '.'
        }`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleIssueFinalInvoice = async (order: DispatchOrder) => {
    setSubmitting(true);
    try {
      const res = await issueFinalInvoiceFromDispatch(order.id, {
        sendToCustomerBot: Boolean(settings.botBackup?.autoSendInvoiceToCustomerBot ?? true),
      });
      showNotice(res.success ? 'success' : 'error', res.message);
      if (res.success && res.invoice) {
        setPrintInvoiceObj(res.invoice);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendBijak = async (order: DispatchOrder) => {
    const res = await resendBijakToWarehouseBot(order.id);
    if (res.length === 0) {
      showNotice(
        'error',
        'ابتدا توکن ربات و شناسه گروه انبار را در بخش «تنظیمات ← ربات تلگرام و بله» وارد کنید.'
      );
      return;
    }
    const okCount = res.filter((r) => r.success).length;
    showNotice(
      okCount > 0 ? 'success' : 'error',
      okCount > 0
        ? `تصویر دستور خروج بدون فی #${order.dispatchNumber} به ${okCount} گروه انبار ارسال شد.`
        : `ارسال بیجک ناموفق بود: ${res[0]?.message || ''}`
    );
  };

  const handleResendFinalizedExit = async (order: DispatchOrder) => {
    const res = await resendFinalizedExitToFactoryBot(order.id);
    if (res.length === 0) {
      showNotice(
        'error',
        'ابتدا یک گروه خروج از کارخانه با گزینه «خروج نهایی با بارکد» در بخش تنظیمات ← ربات تعریف کنید.'
      );
      return;
    }
    const okCount = res.filter((r) => r.success).length;
    showNotice(
      okCount > 0 ? 'success' : 'error',
      okCount > 0
        ? `تصویر وزن خروجی نهایی با بارکد (بدون فی) #${order.dispatchNumber} به ${okCount} گروه ارسال شد.`
        : `ارسال خروج نهایی ناموفق بود: ${res[0]?.message || ''}`
    );
  };

  const handleResendInvoiceBot = async (invoiceId: string) => {
    const res = await resendInvoiceToCustomerBot(invoiceId);
    if (res.length === 0) {
      showNotice(
        'error',
        'شناسه تلگرام/بله این مشتری در بخش طرف‌حساب‌ها یا توکن ربات در تنظیمات وارد نشده است.'
      );
      return;
    }
    const okCount = res.filter((r) => r.success).length;
    showNotice(
      okCount > 0 ? 'success' : 'error',
      okCount > 0
        ? `فایل فاکتور نهایی در ربات برای مشتری ارسال شد.`
        : `خطا در ارسال فایل فاکتور به مشتری: ${res[0]?.message || ''}`
    );
  };

  const pendingForWarehouse = useMemo(
    () => dispatchOrders.filter((d) => d.status === 'pending_warehouse' || d.status === 'scanning'),
    [dispatchOrders]
  );

  const filteredOrders = useMemo(() => {
    return dispatchOrders.filter((o) => {
      const matchStatus =
        statusFilter === 'all' ||
        (statusFilter === 'open' && (o.status === 'pending_warehouse' || o.status === 'scanning')) ||
        (statusFilter === 'ready' && o.status === 'warehouse_finalized') ||
        (statusFilter === 'invoiced' && o.status === 'invoiced');
      const q = listSearch.trim().toLowerCase();
      const matchSearch =
        !q ||
        String(o.dispatchNumber).includes(q) ||
        o.contactName.toLowerCase().includes(q) ||
        o.lines.some((ln) => ln.productTitle.toLowerCase().includes(q));
      return matchStatus && matchSearch;
    });
  }, [dispatchOrders, statusFilter, listSearch]);

  const selectedOrder = useMemo(
    () => dispatchOrders.find((d) => d.id === selectedOrderId) || null,
    [dispatchOrders, selectedOrderId]
  );

  // Matching fabric labels (both available in_stock AND already selected for this order)
  const candidateLabels = useMemo(() => {
    if (!selectedOrder) return [];
    const activeLine = activeLineFilterId
      ? selectedOrder.lines.find((l) => l.id === activeLineFilterId)
      : null;

    const allowedProductIds = activeLine
      ? new Set([activeLine.productId])
      : new Set(selectedOrder.lines.map((l) => l.productId));

    const q = barcodeSearch.trim().toLowerCase();

    return fabricLabels
      .filter((lbl) => {
        const isSelectedHere = selectedOrder.scannedRolls.some((r) => r.labelId === lbl.id);
        const isAvailable = lbl.status === 'in_stock';
        if (!isAvailable && !isSelectedHere) return false;
        if (!allowedProductIds.has(lbl.productId)) return false;

        if (activeLine) {
          if (activeLine.colorName && lbl.colorName.trim() !== activeLine.colorName.trim()) {
            // Still show if already selected here
            if (!isSelectedHere) return false;
          }
          if (activeLine.packageType !== 'any' && lbl.packageType !== activeLine.packageType) {
            if (!isSelectedHere) return false;
          }
        }

        if (q) {
          const whPath = (lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses)).toLowerCase();
          return (
            lbl.qrCode.toLowerCase().includes(q) ||
            lbl.productTitle.toLowerCase().includes(q) ||
            lbl.colorName.toLowerCase().includes(q) ||
            whPath.includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const aSel = selectedOrder.scannedRolls.some((r) => r.labelId === a.id) ? 0 : 1;
        const bSel = selectedOrder.scannedRolls.some((r) => r.labelId === b.id) ? 0 : 1;
        if (aSel !== bSel) return aSel - bSel;
        return a.qrCode.localeCompare(b.qrCode);
      });
  }, [selectedOrder, activeLineFilterId, barcodeSearch, fabricLabels, warehouses]);

  const handleToggleBarcode = (lbl: FabricLabel) => {
    if (!selectedOrder) return;
    const isAlreadySelected = selectedOrder.scannedRolls.some((r) => r.labelId === lbl.id);
    if (isAlreadySelected) {
      unscanLabelFromDispatch(selectedOrder.id, lbl.id);
      showInline('success', `بارکد ${lbl.qrCode} از لیست خروج حذف شد.`);
    } else {
      const res = scanLabelForDispatch(
        selectedOrder.id,
        lbl.qrCode,
        activeLineFilterId || undefined
      );
      showInline(res.success ? 'success' : 'error', res.message);
    }
  };

  const handleAutoPickRemaining = () => {
    if (!selectedOrder) return;
    let added = 0;
    const usedIds = new Set(selectedOrder.scannedRolls.map((r) => r.labelId));

    selectedOrder.lines.forEach((ln) => {
      const remaining = Math.max(0, ln.requestedCount - ln.actualCount);
      if (remaining === 0) return;

      const matching = fabricLabels.filter((lbl) => {
        if (lbl.status !== 'in_stock' || usedIds.has(lbl.id)) return false;
        if (lbl.productId !== ln.productId) return false;
        if (ln.colorName && lbl.colorName.trim() !== ln.colorName.trim()) return false;
        if (ln.packageType !== 'any' && lbl.packageType !== ln.packageType) return false;
        return true;
      });

      for (const lbl of matching.slice(0, remaining)) {
        const res = scanLabelForDispatch(selectedOrder.id, lbl.qrCode, ln.id);
        if (res.success) {
          usedIds.add(lbl.id);
          added++;
        }
      }
    });

    if (added > 0) {
      showInline('success', `${added} بارکد موجود به صورت خودکار مطابق درخواست انتخاب شد.`);
    } else {
      showInline('error', 'بارکد آزاد منطبق دیگری در انبار برای انتخاب خودکار یافت نشد.');
    }
  };

  const handleDetectedScanCode = (code: string) => {
    if (!selectedOrder) return;
    const clean = code.trim();
    if (!clean) return;
    const now = Date.now();
    if (
      lastScannedRef.current.code.toLowerCase() === clean.toLowerCase() &&
      now - lastScannedRef.current.at < 1800
    ) {
      return;
    }
    lastScannedRef.current = { code: clean, at: now };

    const res = scanLabelForDispatch(selectedOrder.id, clean, activeLineFilterId || undefined);
    showInline(res.success ? 'success' : 'error', res.message);
  };

  const handleScanFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || !scanInputCode.trim()) return;
    const res = scanLabelForDispatch(
      selectedOrder.id,
      scanInputCode.trim(),
      activeLineFilterId || undefined
    );
    showInline(res.success ? 'success' : 'error', res.message);
    if (res.success) setScanInputCode('');
    scanInputRef.current?.focus();
  };

  const startInlineCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'دسترسی دوربین در این مرورگر فعال نیست. از بارکدخوان یا تب «انتخاب دستی بارکدها» استفاده کنید.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();

          const scanFrame = () => {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            if (!video || !canvas || !streamRef.current) return;

            if (video.readyState === video.HAVE_ENOUGH_DATA) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                  inversionAttempts: 'dontInvert',
                });
                if (decoded && decoded.data) {
                  handleDetectedScanCode(decoded.data);
                }
              }
            }
            rafRef.current = requestAnimationFrame(scanFrame);
          };

          rafRef.current = requestAnimationFrame(scanFrame);
        }
      }, 100);
    } catch {
      setCameraError(
        'باز کردن دوربین ممکن نشد (مجوز دوربین بررسی شود). می‌توانید بارکدها را با بارکدخوان یا از لیست انتخاب کنید.'
      );
      stopCamera();
    }
  };

  const handleWarehouseFinalize = async () => {
    if (!selectedOrder) return;
    if (selectedOrder.scannedRolls.length === 0) {
      showInline('error', 'ابتدا حداقل یک بارکد/طاقه را انتخاب یا اسکن کنید.');
      return;
    }
    setSubmitting(true);
    try {
      stopCamera();
      const res = await finalizeWarehouseDispatch(
        selectedOrder.id,
        clerkName.trim() || 'انباردار',
        warehouseNotes.trim() || undefined
      );
      showNotice(res.success ? 'success' : 'error', res.message);
      if (res.success && res.finalInvoice) {
        setPrintInvoiceObj(res.finalInvoice);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadge = (status: DispatchOrder['status']) => {
    switch (status) {
      case 'pending_warehouse':
        return (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#B45309]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#B45309]" />
            در انتظار خروج
          </span>
        );
      case 'scanning':
        return (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0F5C52]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#0F5C52]" />
            در حال انتخاب بارکد
          </span>
        );
      case 'warehouse_finalized':
        return (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#171717]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#171717]" />
            آماده ثبت فاکتور
          </span>
        );
      case 'invoiced':
        return (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15803D]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
            فاکتور صادر شد
          </span>
        );
      default:
        return null;
    }
  };

  const isSelectedOrderOpen =
    selectedOrder &&
    (selectedOrder.status === 'pending_warehouse' || selectedOrder.status === 'scanning');

  const selectedLinkedInvoice = selectedOrder?.finalInvoiceId
    ? invoices.find((i) => i.id === selectedOrder.finalInvoiceId)
    : undefined;

  const selectedTotalReq = selectedOrder
    ? selectedOrder.lines.reduce((s, l) => s + l.requestedCount, 0)
    : 0;
  const selectedTotalScanned = selectedOrder ? selectedOrder.scannedRolls.length : 0;
  const selectedTotalWeight = selectedOrder
    ? selectedOrder.scannedRolls.reduce((s, r) => s + (Number(r.weightKg) || 0), 0)
    : 0;

  return (
    <div className="space-y-5">
      {/* Calm Role Switcher & Single Primary CTA */}
      <div className="bg-white p-4 rounded-xl border border-[#E5E5DF] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-[#EFEFEA] rounded-xl gap-1 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setRoleView('employer')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition whitespace-nowrap ${
              roleView === 'employer'
                ? 'bg-white text-[#171717] shadow-xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <UserCheck className={`w-4 h-4 ${roleView === 'employer' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
            <span>کارتابل کارفرما (حواله و ثبت فاکتور)</span>
          </button>

          <button
            type="button"
            onClick={() => setRoleView('warehouse')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition whitespace-nowrap ${
              roleView === 'warehouse'
                ? 'bg-white text-[#171717] shadow-xs'
                : 'text-[#5C5C57] hover:text-[#171717]'
            }`}
          >
            <WarehouseIcon className={`w-4 h-4 ${roleView === 'warehouse' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'}`} />
            <span>کارتابل انباردار (بیجک بدون فی)</span>
            {pendingForWarehouse.length > 0 && (
              <span className="font-mono text-[11px] font-bold text-[#B45309] tabular-nums">
                {pendingForWarehouse.length}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {filteredOrders.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const isBlind = roleView === 'warehouse';
                exportStructuredPdf({
                  companyName: settings.companyName || 'حسابداری مِه',
                  reportTitle: isBlind ? 'گزارش لیست بیجک‌های انبار' : 'گزارش لیست حواله‌های فروش',
                  subtitle: `تعداد حواله: ${filteredOrders.length} فقره`,
                  landscape: true,
                  summaryCards: [
                    { label: 'تعداد حواله', value: String(filteredOrders.length), tone: 'accent' },
                    {
                      label: 'کل طاقه درخواستی',
                      value: String(
                        filteredOrders.reduce(
                          (s, o) => s + o.lines.reduce((x, l) => x + l.requestedCount, 0),
                          0
                        )
                      ),
                    },
                    {
                      label: 'بارکدهای الصاق‌شده',
                      value: String(filteredOrders.reduce((s, o) => s + o.scannedRolls.length, 0)),
                      tone: 'positive',
                    },
                    {
                      label: 'مجموع وزن (kg)',
                      value: filteredOrders
                        .reduce(
                          (s, o) =>
                            s + o.scannedRolls.reduce((x, r) => x + (Number(r.weightKg) || 0), 0),
                          0
                        )
                        .toFixed(2),
                    },
                  ],
                  columns: [
                    { header: 'شماره حواله', key: 'num', align: 'center' },
                    { header: 'تاریخ', key: 'date', align: 'center' },
                    { header: 'مشتری', key: 'contact', align: 'right' },
                    { header: 'درخواستی', key: 'req', align: 'center', format: 'number' },
                    { header: 'الصاق‌شده', key: 'picked', align: 'center', format: 'number' },
                    { header: 'وزن (kg)', key: 'weight', align: 'center', format: 'decimal' },
                    { header: 'وضعیت', key: 'status', align: 'center' },
                    { header: 'فاکتور', key: 'inv', align: 'center' },
                  ],
                  rows: filteredOrders.map((o) => ({
                    num: `#${o.dispatchNumber}`,
                    date: o.date,
                    contact: o.contactName,
                    req: o.lines.reduce((s, l) => s + l.requestedCount, 0),
                    picked: o.scannedRolls.length,
                    weight: Number(
                      o.scannedRolls.reduce((s, r) => s + (Number(r.weightKg) || 0), 0).toFixed(2)
                    ),
                    status:
                      o.status === 'invoiced'
                        ? 'فاکتور شده'
                        : o.status === 'warehouse_finalized'
                        ? 'آماده فاکتور'
                        : o.status === 'scanning'
                        ? 'در حال الصاق'
                        : 'در انتظار خروج',
                    inv: o.finalInvoiceNumber ? `#${o.finalInvoiceNumber}` : '—',
                  })),
                });
              }}
              className="px-3.5 py-2.5 bg-white hover:bg-[#F2F2EE] text-[#171717] border border-[#E5E5DF] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Printer className="w-4 h-4 text-[#5C5C57]" />
              <span>چاپ لیست حواله‌ها</span>
            </button>
          )}
          {roleView === 'employer' && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Plus className="w-4 h-4" />
              <span>صدور حواله خروج جدید</span>
            </button>
          )}
        </div>
      </div>

      {roleView === 'warehouse' && (
        <div className="px-4 py-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-xs text-[#92400E] flex items-center gap-2">
          <WarehouseIcon className="w-4 h-4 shrink-0 text-[#B45309]" />
          <span>
            نمای انباردار — تمامی بیجک‌ها <strong>بدون فی و مبلغ مالی</strong> هستند. روی هر حواله کلیک کنید، بارکدها را انتخاب یا اسکن کنید و خروج انبار را نهایی نمایید.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0F5C52]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* EMPTY STATE */}
      {dispatchOrders.length === 0 ? (
        <div className="p-12 text-center bg-white border border-dashed border-[#D6D6CE] rounded-2xl space-y-3">
          <ClipboardList className="w-10 h-10 text-[#A3A39B] mx-auto" />
          <div className="font-bold text-[#171717] text-sm">هنوز حواله خروجی ثبت نشده است</div>
          <p className="text-xs text-[#5C5C57] max-w-md mx-auto leading-relaxed">
            پارچه‌های درخواستی، تعداد طاقه و فی را ثبت کنید تا حواله در لیست قرار گیرد؛ سپس با کلیک روی هر حواله می‌توانید بارکدها را انتخاب یا اسکن کرده و به ثبت فاکتور ارسال کنید.
          </p>
          {roleView === 'employer' && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold transition"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت اولین حواله خروج</span>
            </button>
          )}
        </div>
      ) : (
        /* MASTER-DETAIL WORKSPACE */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* MASTER LIST: Clickable Dispatch Orders */}
          <div
            className={`lg:col-span-4 bg-white rounded-xl border border-[#E5E5DF] overflow-hidden ${
              mobileShowDetail ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="p-3.5 border-b border-[#EFEFEA] space-y-2.5 bg-[#FBFBF9]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#171717]">
                  لیست حواله‌های خروج ({filteredOrders.length})
                </span>
                <span className="text-[11px] text-[#8A8A82]">برای مشاهده اقلام کلیک کنید</span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  placeholder="جستجوی شماره حواله، مشتری یا پارچه..."
                  className="w-full pr-8 pl-3 py-1.5 text-xs bg-white border border-[#E5E5DF] rounded-lg outline-hidden focus:border-[#0F5C52] transition"
                />
              </div>

              <div className="flex items-center gap-1 overflow-x-auto text-[11px]">
                {[
                  { id: 'all', label: 'همه' },
                  { id: 'open', label: 'باز' },
                  { id: 'ready', label: 'آماده فاکتور' },
                  { id: 'invoiced', label: 'فاکتور شده' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id as 'all' | 'open' | 'ready' | 'invoiced')}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition whitespace-nowrap ${
                      statusFilter === f.id
                        ? 'bg-[#0F5C52] text-white'
                        : 'text-[#5C5C57] hover:bg-[#EFEFEA]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-[#EFEFEA] max-h-[680px] overflow-y-auto">
              {filteredOrders.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#8A8A82]">
                  حواله‌ای با این فیلتر پیدا نشد.
                </div>
              ) : (
                filteredOrders.map((order) => {
                  const isSelected = order.id === selectedOrderId;
                  const totalReq = order.lines.reduce((s, l) => s + l.requestedCount, 0);
                  const totalPicked = order.scannedRolls.length;
                  const totalWeight = order.scannedRolls.reduce(
                    (s, r) => s + (Number(r.weightKg) || 0),
                    0
                  );
                  const pct = totalReq > 0 ? Math.min(100, Math.round((totalPicked / totalReq) * 100)) : 0;

                  return (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => {
                        setSelectedOrderId(order.id);
                        setActiveLineFilterId(null);
                        setBarcodeSearch('');
                        setInlineFeedback(null);
                        setMobileShowDetail(true);
                      }}
                      className={`w-full text-right p-3.5 transition relative flex flex-col gap-2 ${
                        isSelected
                          ? 'bg-[#ECF5F3]/75'
                          : 'bg-white hover:bg-[#FBFBF9]'
                      }`}
                    >
                      {isSelected && (
                        <span className="absolute right-0 top-2 bottom-2 w-1 rounded-l-full bg-[#0F5C52]" />
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-xs text-[#171717] tabular-nums">
                            #{order.dispatchNumber}
                          </span>
                          <span className="font-semibold text-xs text-[#171717] truncate">
                            {order.contactName}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#8A8A82] shrink-0 tabular-nums">
                          {order.date}
                        </span>
                      </div>

                      <div className="text-[11px] text-[#5C5C57] truncate">
                        {order.lines
                          .map((ln) => `${ln.productTitle} (${ln.requestedCount})`)
                          .join(' · ')}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        {statusBadge(order.status)}
                        <span className="font-mono text-[11px] text-[#5C5C57] tabular-nums">
                          <strong className="text-[#171717]">{totalPicked}</strong> از {totalReq} طاقه
                          {totalWeight > 0 && (
                            <span className="text-[#0F5C52] font-semibold mr-1.5">
                              · {totalWeight.toFixed(1)} kg
                            </span>
                          )}
                        </span>
                      </div>

                      {/* Subtle Progress Line */}
                      <div className="w-full h-1 bg-[#EFEFEA] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            order.status === 'invoiced'
                              ? 'bg-[#15803D]'
                              : 'bg-[#0F5C52]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* DETAIL WORKSPACE: Requested Items -> Pick or Scan Barcodes -> Send to Invoice */}
          <div
            className={`lg:col-span-8 space-y-4 ${
              mobileShowDetail ? 'block' : 'hidden lg:block'
            }`}
          >
            {!selectedOrder ? (
              <div className="bg-white rounded-xl border border-[#E5E5DF] p-12 text-center text-xs text-[#8A8A82]">
                برای مشاهده اقلام درخواستی و انتخاب یا اسکن بارکدها، یکی از حواله‌های لیست را انتخاب کنید.
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden">
                {/* Detail Top Header */}
                <div className="p-4 sm:p-5 border-b border-[#EFEFEA] bg-[#FBFBF9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setMobileShowDetail(false)}
                        className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#E5E5DF] rounded-lg text-xs font-semibold text-[#171717]"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                        <span>لیست حواله‌ها</span>
                      </button>

                      <h2 className="text-base font-bold text-[#171717] flex items-center gap-2">
                        <span className="font-mono tabular-nums">
                          {roleView === 'warehouse' ? 'بیجک' : 'حواله خروج'} #{selectedOrder.dispatchNumber}
                        </span>
                        <span className="text-[#D6D6CE]">/</span>
                        <span>{selectedOrder.contactName}</span>
                      </h2>
                      {statusBadge(selectedOrder.status)}
                    </div>
                    <div className="text-[11px] text-[#5C5C57] flex items-center gap-3 flex-wrap tabular-nums">
                      <span>تاریخ: {selectedOrder.date}</span>
                      <span>
                        انتخاب‌شده: <strong className="text-[#171717]">{selectedTotalScanned}</strong> از{' '}
                        {selectedTotalReq} طاقه
                      </span>
                      <span>
                        وزن کل: <strong className="text-[#0F5C52] font-mono">{selectedTotalWeight.toFixed(2)} kg</strong>
                      </span>
                      {selectedOrder.notes && <span>توضیحات: {selectedOrder.notes}</span>}
                    </div>
                  </div>

                  {/* Quiet Utility Actions */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {roleView === 'employer' && (
                      <button
                        type="button"
                        onClick={() => {
                          setPrintBijakMode('priced');
                          setPrintBijakOrder(selectedOrder);
                        }}
                        className="px-3 py-1.5 bg-[#ECF5F3] hover:bg-[#DCECE8] text-[#0F5C52] border border-[#C6E2DC] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>چاپ حواله فروش (با فی)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPrintBijakMode('blind');
                        setPrintBijakOrder(selectedOrder);
                      }}
                      className="px-3 py-1.5 bg-white hover:bg-[#F2F2EE] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                    >
                      <Printer className="w-3.5 h-3.5 text-[#5C5C57]" />
                      <span>چاپ بیجک (بدون فی)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        try {
                          sessionStorage.setItem(
                            'meh_pending_chat_report',
                            JSON.stringify({
                              type: 'dispatch',
                              entityId: selectedOrder.id,
                              hidePrices: roleView === 'warehouse',
                            })
                          );
                        } catch {}
                        window.dispatchEvent(
                          new CustomEvent('meh:open-chat-report', {
                            detail: {
                              type: 'dispatch',
                              entityId: selectedOrder.id,
                              hidePrices: roleView === 'warehouse',
                            },
                          })
                        );
                      }}
                      title="ارسال حواله به گفتگوی داخلی"
                      className="px-3 py-1.5 bg-white hover:bg-[#F2F2EE] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#0F5C52]" />
                      <span>ارسال به گفتگو</span>
                    </button>

                    {(selectedOrder.status === 'warehouse_finalized' || selectedOrder.status === 'invoiced') &&
                      selectedOrder.scannedRolls.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleResendFinalizedExit(selectedOrder)}
                          className="px-3 py-1.5 bg-[#ECF5F3] hover:bg-[#DDF0EC] text-[#0B463E] border border-[#C6E2DC] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                        >
                          <Bot className="w-3.5 h-3.5 text-[#0F5C52]" />
                          <span>
                            {selectedOrder.finalizedExitSentToBot
                              ? 'ارسال مجدد خروج نهایی (بدون فی)'
                              : 'ارسال خروج نهایی به گروه کارخانه'}
                          </span>
                        </button>
                      )}

                    {roleView === 'employer' && isSelectedOrderOpen && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleResendBijak(selectedOrder)}
                          className="px-3 py-1.5 bg-white hover:bg-[#F2F2EE] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                        >
                          <Bot className="w-3.5 h-3.5 text-[#5C5C57]" />
                          <span>ارسال دستور خروج به گروه انبار</span>
                        </button>
                        {confirmDeleteOrderId === selectedOrder.id ? (
                          <div className="inline-flex items-center gap-1 bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-2 py-1">
                            <span className="text-[11px] font-semibold text-[#B91C1C]">حذف؟</span>
                            <button
                              type="button"
                              onClick={() => {
                                deleteDispatchOrder(selectedOrder.id);
                                setConfirmDeleteOrderId(null);
                              }}
                              className="px-2 py-0.5 bg-[#B91C1C] text-white rounded text-[10px] font-bold"
                            >
                              بله
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOrderId(null)}
                              className="px-2 py-0.5 bg-white text-[#171717] border border-[#E5E5DF] rounded text-[10px] font-semibold"
                            >
                              لغو
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOrderId(selectedOrder.id)}
                            title="حذف حواله"
                            className="p-1.5 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-6 text-xs">
                  {/* STEP 1: REQUESTED ITEMS TABLE */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 font-bold text-[#171717]">
                        <span className="w-5 h-5 rounded-full bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center font-mono text-[11px]">
                          ۱
                        </span>
                        <span>اقلام درخواست‌شده برای خروج</span>
                      </div>
                      {activeLineFilterId && (
                        <button
                          type="button"
                          onClick={() => setActiveLineFilterId(null)}
                          className="text-[11px] font-semibold text-[#0F5C52] hover:underline"
                        >
                          نمایش بارکدهای همه ردیف‌ها
                        </button>
                      )}
                    </div>

                    <PinchZoomReportWrapper contentMinWidth={700} className="border border-[#EFEFEA] rounded-xl">
                      <table className="w-full text-right border-collapse">
                        <thead className="bg-[#FBFBF9] text-[#5C5C57] font-semibold border-b border-[#EFEFEA]">
                          <tr>
                            <th className="py-2.5 px-3">پارچه</th>
                            <th className="py-2.5 px-3">رنگ / نوع</th>
                            <th className="py-2.5 px-3">درخواستی</th>
                            <th className="py-2.5 px-3">انتخاب/اسکن</th>
                            <th className="py-2.5 px-3">وزن کل (kg)</th>
                            {roleView === 'employer' && (
                              <>
                                <th className="py-2.5 px-3 text-left">فی ({settings.currency})</th>
                                <th className="py-2.5 px-3 text-left">مبلغ</th>
                              </>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFEFEA]">
                          {selectedOrder.lines.map((ln) => {
                            const isFiltered = activeLineFilterId === ln.id;
                            const isDone = ln.actualCount >= ln.requestedCount;
                            return (
                              <tr
                                key={ln.id}
                                onClick={() =>
                                  isSelectedOrderOpen &&
                                  setActiveLineFilterId(isFiltered ? null : ln.id)
                                }
                                className={`transition ${
                                  isSelectedOrderOpen ? 'cursor-pointer' : ''
                                } ${
                                  isFiltered
                                    ? 'bg-[#ECF5F3]/80'
                                    : 'hover:bg-[#FBFBF9]'
                                }`}
                              >
                                <td className="py-2.5 px-3 font-semibold text-[#171717]">
                                  <div className="flex items-center gap-1.5">
                                    {isDone && (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                                    )}
                                    <span>{ln.productTitle}</span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-[#5C5C57]">
                                  {ln.colorName || 'همه رنگ‌ها'} ·{' '}
                                  {ln.packageType === 'roll'
                                    ? 'طاقه'
                                    : ln.packageType === 'compact'
                                    ? 'کامپکت'
                                    : 'طاقه/کامپکت'}
                                </td>
                                <td className="py-2.5 px-3 font-mono font-bold text-[#171717] tabular-nums">
                                  {ln.requestedCount} عدد
                                </td>
                                <td
                                  className={`py-2.5 px-3 font-mono font-bold tabular-nums ${
                                    isDone ? 'text-[#15803D]' : 'text-[#0F5C52]'
                                  }`}
                                >
                                  {ln.actualCount} از {ln.requestedCount}
                                </td>
                                <td className="py-2.5 px-3 font-mono font-bold text-[#171717] tabular-nums">
                                  {ln.actualWeightKg > 0
                                    ? `${Number(ln.actualWeightKg).toFixed(2)} kg`
                                    : '—'}
                                </td>
                                {roleView === 'employer' && (
                                  <>
                                    <td className="py-2.5 px-3 font-mono text-[#5C5C57] text-left tabular-nums">
                                      {formatCurrency(ln.unitPrice, settings.currency)}
                                    </td>
                                    <td className="py-2.5 px-3 font-mono font-bold text-[#171717] text-left tabular-nums">
                                      {ln.actualWeightKg > 0
                                        ? formatCurrency(
                                            Math.round(ln.actualWeightKg * ln.unitPrice),
                                            settings.currency
                                          )
                                        : '—'}
                                    </td>
                                  </>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </PinchZoomReportWrapper>
                  </div>

                  {/* STEP 2: PICK BARCODES FROM LIST OR SCAN QR/BARCODE (when open) */}
                  {isSelectedOrderOpen && (
                    <div className="space-y-4 pt-4 border-t border-[#EFEFEA]">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 font-bold text-[#171717]">
                          <span className="w-5 h-5 rounded-full bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center font-mono text-[11px]">
                            ۲
                          </span>
                          <span>انتخاب بارکدها از لیست یا اسکن QR</span>
                        </div>

                        {/* Mode Switcher: Manual Select vs Scan */}
                        <div className="inline-flex items-center p-1 bg-[#EFEFEA] rounded-xl gap-1">
                          <button
                            type="button"
                            onClick={() => setPickingMode('select')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                              pickingMode === 'select'
                                ? 'bg-white text-[#171717] shadow-xs'
                                : 'text-[#5C5C57] hover:text-[#171717]'
                            }`}
                          >
                            <ListChecks
                              className={`w-3.5 h-3.5 ${
                                pickingMode === 'select' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'
                              }`}
                            />
                            <span>انتخاب بارکد از لیست</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPickingMode('scan')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                              pickingMode === 'scan'
                                ? 'bg-white text-[#171717] shadow-xs'
                                : 'text-[#5C5C57] hover:text-[#171717]'
                            }`}
                          >
                            <QrCode
                              className={`w-3.5 h-3.5 ${
                                pickingMode === 'scan' ? 'text-[#0F5C52]' : 'text-[#8A8A82]'
                              }`}
                            />
                            <span>اسکن با دوربین یا بارکدخوان</span>
                          </button>
                        </div>
                      </div>

                      {inlineFeedback && (
                        <div
                          className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                            inlineFeedback.type === 'success'
                              ? 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0F5C52]'
                              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                          }`}
                        >
                          {inlineFeedback.type === 'success' ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                          ) : (
                            <AlertCircle className="w-4 h-4 shrink-0" />
                          )}
                          <span>{inlineFeedback.text}</span>
                        </div>
                      )}

                      {/* MODE A: MANUAL BARCODE LIST PICKER */}
                      {pickingMode === 'select' && (
                        <div className="space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="relative flex-1">
                              <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={barcodeSearch}
                                onChange={(e) => setBarcodeSearch(e.target.value)}
                                placeholder="جستجو با کد بارکد، رنگ یا نام انبار..."
                                className="w-full pr-9 pl-3 py-2 text-xs bg-[#F7F7F5] border border-[#E5E5DF] rounded-xl outline-hidden focus:bg-white focus:border-[#0F5C52] transition"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleAutoPickRemaining}
                              className="px-3 py-2 bg-white hover:bg-[#FBFBF9] text-[#0F5C52] border border-[#C6E2DC] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition shrink-0"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>انتخاب خودکار به تعداد درخواستی</span>
                            </button>
                          </div>

                          <div className="border border-[#EFEFEA] rounded-xl overflow-hidden">
                            <div className="max-h-64 overflow-y-auto divide-y divide-[#EFEFEA]">
                              {candidateLabels.length === 0 ? (
                                <div className="p-8 text-center text-[#8A8A82] space-y-1">
                                  <div>بارکد آزادی برای پارچه‌های این حواله در انبار پیدا نشد.</div>
                                  <div className="text-[11px]">
                                    ابتدا از تب «لیبل طاقه و کامپکت» برای این پارچه ورود ثبت کنید.
                                  </div>
                                </div>
                              ) : (
                                candidateLabels.map((lbl) => {
                                  const isSelected = selectedOrder.scannedRolls.some(
                                    (r) => r.labelId === lbl.id
                                  );
                                  const whPath =
                                    lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses);

                                  return (
                                    <button
                                      key={lbl.id}
                                      type="button"
                                      onClick={() => handleToggleBarcode(lbl)}
                                      className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-right transition ${
                                        isSelected
                                          ? 'bg-[#ECF5F3]/75'
                                          : 'bg-white hover:bg-[#FBFBF9]'
                                      }`}
                                    >
                                      <div className="flex items-center gap-3 min-w-0">
                                        <span
                                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
                                            isSelected
                                              ? 'bg-[#0F5C52] border-[#0F5C52] text-white'
                                              : 'bg-white border-[#D6D6CE]'
                                          }`}
                                        >
                                          {isSelected && <Check className="w-3.5 h-3.5" />}
                                        </span>
                                        <div className="min-w-0">
                                          <div className="font-semibold text-[#171717] flex items-center gap-2 flex-wrap">
                                            <span className="font-mono text-[#0F5C52]" dir="ltr">
                                              {lbl.qrCode}
                                            </span>
                                            <span>{lbl.productTitle}</span>
                                            <span className="text-[#5C5C57] font-normal">
                                              — {lbl.colorName}
                                            </span>
                                          </div>
                                          <div className="text-[11px] text-[#8A8A82] flex items-center gap-2 mt-0.5 truncate">
                                            <span>{lbl.packageType === 'roll' ? 'طاقه' : 'کامپکت'}</span>
                                            <span>·</span>
                                            <span className="truncate">{whPath}</span>
                                          </div>
                                        </div>
                                      </div>

                                      <span className="font-mono font-bold text-[#171717] tabular-nums shrink-0">
                                        {Number(lbl.weightKg).toFixed(2)} kg
                                      </span>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* MODE B: CAMERA / BARCODE GUN SCANNER */}
                      {pickingMode === 'scan' && (
                        <div className="p-4 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#171717] flex items-center gap-1.5">
                              <Camera className="w-4 h-4 text-[#0F5C52]" />
                              <span>اسکن با دوربین گوشی یا بارکدخوان لیزری</span>
                            </span>
                            <div className="flex items-center gap-2">
                              {cameraActive ? (
                                <button
                                  type="button"
                                  onClick={stopCamera}
                                  className="px-3 py-1.5 bg-[#B91C1C] text-white rounded-lg text-xs font-semibold"
                                >
                                  توقف دوربین
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={startInlineCamera}
                                  className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                                >
                                  <Camera className="w-3.5 h-3.5" />
                                  <span>روشن کردن دوربین</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  stopCamera();
                                  setScannerOrder(selectedOrder);
                                }}
                                className="px-3 py-1.5 bg-white hover:bg-[#F2F2EE] text-[#171717] border border-[#E5E5DF] rounded-lg text-xs font-semibold"
                              >
                                نمای تمام‌صفحه
                              </button>
                            </div>
                          </div>

                          {cameraError && (
                            <div className="p-2.5 bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-lg text-[11px]">
                              {cameraError}
                            </div>
                          )}

                          {cameraActive && (
                            <div className="relative rounded-xl overflow-hidden bg-[#171717] border border-[#E5E5DF] aspect-video max-h-64 mx-auto flex items-center justify-center">
                              <video
                                ref={videoRef}
                                playsInline
                                muted
                                className="w-full h-full object-cover"
                              />
                              <canvas ref={canvasRef} className="hidden" />
                              <div className="absolute inset-0 border-2 border-[#0F5C52] m-6 rounded-xl pointer-events-none" />
                            </div>
                          )}

                          <form onSubmit={handleScanFormSubmit} className="flex gap-2">
                            <div className="relative flex-1">
                              <ScanLine className="w-4 h-4 text-[#8A8A82] absolute right-3 top-1/2 -translate-y-1/2" />
                              <input
                                ref={scanInputRef}
                                type="text"
                                autoFocus
                                value={scanInputCode}
                                onChange={(e) => setScanInputCode(e.target.value)}
                                placeholder="بارکد یا کد QR طاقه را اسکن کنید و Enter بزنید..."
                                dir="ltr"
                                className="w-full bg-white border border-[#E5E5DF] rounded-xl pr-9 pl-3 py-2 font-mono text-xs outline-hidden focus:border-[#0F5C52]"
                              />
                            </div>
                            <button
                              type="submit"
                              className="px-4 py-2 bg-[#171717] hover:bg-[#2E2E2B] text-white rounded-xl font-semibold shrink-0 transition"
                            >
                              ثبت بارکد
                            </button>
                          </form>
                        </div>
                      )}
                    </div>
                  )}

                  {/* SELECTED / SCANNED BARCODES LIST */}
                  {selectedOrder.scannedRolls.length > 0 && (
                    <div className="space-y-2.5 pt-4 border-t border-[#EFEFEA]">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#171717]">
                          بارکدهای انتخاب‌شده برای خروج ({selectedTotalScanned} طاقه)
                        </span>
                        <span className="font-mono font-bold text-[#0F5C52] tabular-nums">
                          وزن کل: {selectedTotalWeight.toFixed(2)} kg
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                        {selectedOrder.scannedRolls.map((r, idx) => (
                          <div
                            key={r.labelId}
                            className="px-3 py-2 bg-[#FBFBF9] border border-[#EFEFEA] rounded-lg flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[#171717] flex items-center gap-1.5 truncate">
                                <span className="font-mono text-[#8A8A82]">{idx + 1}.</span>
                                <span className="font-mono text-[#0F5C52]" dir="ltr">
                                  {r.qrCode}
                                </span>
                                <span className="truncate text-[#5C5C57] font-normal">
                                  {r.productTitle} ({r.colorName})
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-bold text-[#171717] tabular-nums">
                                {Number(r.weightKg).toFixed(2)} kg
                              </span>
                              {isSelectedOrderOpen && (
                                <button
                                  type="button"
                                  onClick={() => unscanLabelFromDispatch(selectedOrder.id, r.labelId)}
                                  title="حذف از انتخاب"
                                  className="p-1 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded transition"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* STEP 3: SEND TO INVOICE REGISTRATION / FINALIZE */}
                  <div className="pt-4 border-t border-[#EFEFEA]">
                    {selectedOrder.status === 'invoiced' && selectedLinkedInvoice ? (
                      <div className="p-4 bg-[#ECF5F3] border border-[#C6E2DC] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="font-bold text-[#0F5C52] flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              فاکتور نهایی شماره #{selectedLinkedInvoice.invoiceNumber} برای این حواله ثبت شده است
                            </span>
                          </div>
                          <div className="text-[11px] text-[#0F5C52]/80 tabular-nums">
                            مبلغ کل: {formatCurrency(selectedLinkedInvoice.grandTotal, settings.currency)}
                            {selectedOrder.customerBotSent &&
                              ` · ارسال شده به ربات مشتری (${selectedOrder.customerBotSentAt})`}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setPrintInvoiceObj(selectedLinkedInvoice)}
                            className="px-3.5 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>چاپ فاکتور #{selectedLinkedInvoice.invoiceNumber}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResendInvoiceBot(selectedLinkedInvoice.id)}
                            className="px-3 py-2 bg-white hover:bg-[#FBFBF9] text-[#171717] border border-[#C6E2DC] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
                          >
                            <Send className="w-3.5 h-3.5 text-[#0F5C52]" />
                            <span>ارسال به ربات مشتری</span>
                          </button>
                        </div>
                      </div>
                    ) : roleView === 'warehouse' ? (
                      /* WAREHOUSE CLERK FINALIZATION */
                      isSelectedOrderOpen ? (
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 font-bold text-[#171717]">
                            <span className="w-5 h-5 rounded-full bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center font-mono text-[11px]">
                              ۳
                            </span>
                            <span>نهایی‌سازی خروج انبار و ارسال به ثبت فاکتور</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="ledger-label">نام انباردار تحویل‌دهنده</label>
                              <input
                                type="text"
                                value={clerkName}
                                onChange={(e) => setClerkName(e.target.value)}
                                className="ledger-input"
                              />
                            </div>
                            <div>
                              <label className="ledger-label">یادداشت باربری / تحویل (اختیاری)</label>
                              <input
                                type="text"
                                value={warehouseNotes}
                                onChange={(e) => setWarehouseNotes(e.target.value)}
                                placeholder="نام راننده، شماره باربری..."
                                className="ledger-input"
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={submitting || selectedOrder.scannedRolls.length === 0}
                            onClick={handleWarehouseFinalize}
                            className="w-full py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-40 text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition"
                          >
                            <PackageCheck className="w-4 h-4" />
                            <span>
                              {submitting
                                ? 'در حال نهایی‌سازی...'
                                : selectedOrder.scannedRolls.length === 0
                                ? 'ابتدا بارکدها را انتخاب یا اسکن کنید'
                                : 'نهایی‌سازی خروج انبار و ارسال وزن‌ها برای ثبت فاکتور'}
                            </span>
                          </button>
                        </div>
                      ) : (
                        <div className="p-3.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl text-xs text-[#5C5C57] flex items-center justify-between">
                          <span>
                            خروج این بیجک توسط <strong>{selectedOrder.warehouseClerkName || 'انباردار'}</strong> در ساعت{' '}
                            {selectedOrder.warehouseFinalizedAt} نهایی شده و در انتظار ثبت فاکتور است.
                          </span>
                        </div>
                      )
                    ) : (
                      /* EMPLOYER: SEND DIRECTLY TO INVOICE REGISTRATION */
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 font-bold text-[#171717]">
                            <span className="w-5 h-5 rounded-full bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center font-mono text-[11px]">
                              ۳
                            </span>
                            <span>ارسال به ثبت فاکتور</span>
                          </div>
                          <p className="text-[11px] text-[#5C5C57]">
                            {selectedOrder.scannedRolls.length === 0
                              ? 'ابتدا از بخش بالا بارکدهای خروج را انتخاب یا اسکن کنید تا وزن دقیق به فاکتور منتقل شود.'
                              : `${selectedTotalScanned} بارکد با وزن کل ${selectedTotalWeight.toFixed(
                                  2
                                )} کیلوگرم آماده انتقال به فرم ثبت فاکتور است.`}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={selectedOrder.scannedRolls.length === 0}
                            onClick={() => {
                              stopCamera();
                              setInvoiceModalDispatch(selectedOrder);
                            }}
                            className="px-5 py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-40 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition"
                          >
                            <Receipt className="w-4 h-4" />
                            <span>ارسال به فرم ثبت فاکتور</span>
                          </button>

                          {selectedOrder.status === 'warehouse_finalized' && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleIssueFinalInvoice(selectedOrder)}
                              className="px-3.5 py-2.5 bg-white hover:bg-[#FBFBF9] text-[#171717] border border-[#E5E5DF] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
                            >
                              <FileCheck2 className="w-4 h-4 text-[#0F5C52]" />
                              <span>صدور فوری فاکتور نسیه</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CREATE DISPATCH MODAL — Calm White Editorial Design */}
      {createModalOpen && (
        <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 overflow-hidden">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-3xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h4 className="font-bold text-sm sm:text-base text-[#171717] truncate">صدور حواله خروج جدید</h4>
                <p className="text-[11px] text-[#5C5C57] truncate">
                  مشتری، پارچه‌های درخواستی، تعداد طاقه و فی را مشخص کنید تا در لیست حواله‌ها ثبت شود.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="p-1.5 text-[#8A8A82] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-4 overflow-y-auto overscroll-contain flex-1 min-h-0 space-y-4 text-xs pb-safe">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="ledger-label">انتخاب مشتری *</label>
                  <select
                    required
                    value={formHeader.contactId}
                    onChange={(e) => setFormHeader((p) => ({ ...p, contactId: e.target.value }))}
                    className="ledger-input"
                  >
                    <option value="">-- انتخاب مشتری --</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="ledger-label">تاریخ حواله</label>
                  <input
                    type="text"
                    value={formHeader.date}
                    onChange={(e) => setFormHeader((p) => ({ ...p, date: e.target.value }))}
                    className="ledger-input font-mono text-center tabular-nums"
                  />
                </div>
              </div>

              {/* Lines */}
              <div className="space-y-3 pt-3 border-t border-[#EFEFEA]">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#171717]">اقلام درخواستی خروج</span>
                  <button
                    type="button"
                    onClick={() => {
                      const firstProd = products[0];
                      setDraftLines((prev) => [
                        ...prev,
                        {
                          id: `dl-${Date.now()}-${prev.length}`,
                          productId: firstProd?.id || '',
                          colorName: '',
                          packageType: 'roll',
                          requestedCount: 1,
                          unitPrice: firstProd?.salePrice || 0,
                          taxPercent: settings.enableTax ? settings.taxRate || 0 : 0,
                          discountPercent: 0,
                          preferredWarehouseId: '',
                        },
                      ]);
                    }}
                    className="px-3 py-1.5 bg-[#ECF5F3] hover:bg-[#DFF0EC] text-[#0F5C52] rounded-lg font-semibold flex items-center gap-1 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>افزودن ردیف پارچه</span>
                  </button>
                </div>

                {draftLines.map((ln, idx) => (
                  <div
                    key={ln.id}
                    className="p-3.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#5C5C57]">ردیف {idx + 1}</span>
                      {draftLines.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftLines((prev) => prev.filter((x) => x.id !== ln.id))
                          }
                          className="text-[#B91C1C] hover:underline font-semibold"
                        >
                          حذف ردیف
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="ledger-label">پارچه / کالا *</label>
                        <select
                          required
                          value={ln.productId}
                          onChange={(e) => {
                            const prd = products.find((p) => p.id === e.target.value);
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.id === ln.id
                                  ? {
                                      ...x,
                                      productId: e.target.value,
                                      unitPrice: prd?.salePrice || x.unitPrice,
                                    }
                                  : x
                              )
                            );
                          }}
                          className="ledger-input"
                        >
                          <option value="">-- انتخاب پارچه --</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title} ({p.stockQuantity} {p.unit})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="ledger-label">رنگ (اختیاری)</label>
                        <input
                          list={`colors-list-${ln.id}`}
                          value={ln.colorName}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.id === ln.id ? { ...x, colorName: e.target.value } : x
                              )
                            )
                          }
                          placeholder="همه رنگ‌ها یا نام رنگ..."
                          className="ledger-input"
                        />
                        <datalist id={`colors-list-${ln.id}`}>
                          {COMMON_FABRIC_COLORS.map((c) => (
                            <option key={c.name} value={c.name} />
                          ))}
                        </datalist>
                      </div>

                      <div>
                        <label className="ledger-label">نوع بسته‌بندی</label>
                        <select
                          value={ln.packageType}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.id === ln.id
                                  ? { ...x, packageType: e.target.value as FabricPackageType | 'any' }
                                  : x
                              )
                            )
                          }
                          className="ledger-input"
                        >
                          <option value="roll">طاقه</option>
                          <option value="compact">کامپکت</option>
                          <option value="any">طاقه یا کامپکت</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="ledger-label">تعداد طاقه *</label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={ln.requestedCount}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.id === ln.id
                                  ? { ...x, requestedCount: Number(e.target.value) || 1 }
                                  : x
                              )
                            )
                          }
                          className="ledger-input font-mono tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="ledger-label">فی هر کیلوگرم ({settings.currency}) *</label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={ln.unitPrice}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.id === ln.id ? { ...x, unitPrice: Number(e.target.value) || 0 } : x
                              )
                            )
                          }
                          className="ledger-input font-mono tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="ledger-label">مالیات (٪)</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={ln.taxPercent}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.id === ln.id ? { ...x, taxPercent: Number(e.target.value) || 0 } : x
                              )
                            )
                          }
                          className="ledger-input font-mono tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="ledger-label">انبار پیشنهادی</label>
                        <select
                          value={ln.preferredWarehouseId}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.id === ln.id
                                  ? { ...x, preferredWarehouseId: e.target.value }
                                  : x
                              )
                            )
                          }
                          className="ledger-input"
                        >
                          <option value="">همه انبارها</option>
                          {flatWarehouses.map((n) => (
                            <option key={n.warehouse.id} value={n.warehouse.id}>
                              {'— '.repeat(n.depth)}
                              {n.warehouse.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {(contacts.length === 0 || products.length === 0) && (
                <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-[11px] text-[#92400E]">
                  {contacts.length === 0 && 'ابتدا حداقل یک مشتری در بخش «اشخاص» ثبت کنید. '}
                  {products.length === 0 && 'ابتدا حداقل یک کالا/پارچه در بخش «کالا و خدمات» ثبت کنید.'}
                </div>
              )}

              <div className="p-3 bg-[#ECF5F3] border border-[#C6E2DC] rounded-xl flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[#0F5C52]">
                  جمع اقلام حواله: {draftLines.reduce((s, l) => s + (Number(l.requestedCount) || 0), 0)} طاقه/کامپکت در {draftLines.filter((l) => l.productId).length} ردیف
                </span>
                <span className="text-[#5C5C57]">
                  مبلغ نهایی دقیق پس از الصاق بارکد و ثبت وزن واقعی طاقه‌ها محاسبه می‌شود.
                </span>
              </div>

              <div>
                <label className="ledger-label">توضیحات حواله (اختیاری)</label>
                <input
                  type="text"
                  value={formHeader.notes}
                  onChange={(e) => setFormHeader((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="نحوه ارسال، باربری، یادداشت تحویل..."
                  className="ledger-input"
                />
              </div>

              <div className="space-y-2 bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl p-3.5">
                <label className="flex items-center gap-2 cursor-pointer font-medium text-[#171717]">
                  <input
                    type="checkbox"
                    checked={formHeader.sendToWarehouseBot}
                    onChange={(e) =>
                      setFormHeader((p) => ({ ...p, sendToWarehouseBot: e.target.checked }))
                    }
                    className="accent-[#0F5C52]"
                  />
                  <span>ارسال هم‌زمان بیجک بدون فی به گروه انبار در ربات تلگرام / بله</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer font-medium text-[#171717]">
                  <input
                    type="checkbox"
                    checked={formHeader.autoIssueInvoiceOnFinalize}
                    onChange={(e) =>
                      setFormHeader((p) => ({
                        ...p,
                        autoIssueInvoiceOnFinalize: e.target.checked,
                      }))
                    }
                    className="accent-[#0F5C52]"
                  />
                  <span>
                    در صورت تطابق دقیق ردیف‌ها و کالاهای رسید خروج با حواله، فاکتور فروش هم‌زمان و خودکار صادر شود (در غیر این صورت پس از بررسی، دستی ثبت می‌شود)
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#EFEFEA]">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-4 py-2.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#F2F2EE] rounded-xl font-medium transition"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-semibold flex items-center gap-1.5 transition"
                >
                  <Send className="w-4 h-4" />
                  <span>{submitting ? 'در حال ثبت...' : 'ثبت حواله خروج'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FULL-SCREEN INVOICE REGISTRATION MODAL PRE-FILLED FROM SELECTED DISPATCH */}
      {invoiceModalDispatch && (
        <InvoiceModal
          initialType="sales"
          prefillFromDispatch={invoiceModalDispatch}
          onClose={() => setInvoiceModalDispatch(null)}
          onDispatchInvoiceSaved={(inv) => {
            showNotice(
              'success',
              `فاکتور شماره #${inv.invoiceNumber} بر اساس حواله خروج #${invoiceModalDispatch.dispatchNumber} با موفقیت ثبت شد.`
            );
          }}
          onSavedAndPrint={(inv) => {
            setPrintInvoiceObj(inv);
          }}
        />
      )}

      {scannerOrder && (
        <QrScannerModal
          dispatchOrder={scannerOrder}
          onClose={() => setScannerOrder(null)}
          onFinalized={() => setScannerOrder(null)}
        />
      )}

      {printBijakOrder && (
        <BijakPrintModal
          dispatchOrder={printBijakOrder}
          initialMode={roleView === 'warehouse' ? 'blind' : printBijakMode}
          hidePrices={roleView === 'warehouse'}
          onClose={() => setPrintBijakOrder(null)}
        />
      )}

      {printInvoiceObj && (
        <InvoicePrintModal
          invoice={printInvoiceObj}
          onClose={() => setPrintInvoiceObj(null)}
        />
      )}
    </div>
  );
};
