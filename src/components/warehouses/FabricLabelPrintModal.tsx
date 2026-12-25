import React, { useEffect, useMemo, useState } from 'react';
import { FabricLabel, LabelBarcodeMode, LabelFontScale, LabelLayoutStyle, LabelTemplateSettings } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import {
  DEFAULT_LABEL_TEMPLATE,
  LABEL_SIZE_PRESETS,
  generateBarcode128DataUrl,
  generateQrDataUrl,
  getLabelReferenceCode,
  getWarehouseFullPath,
} from '../../utils/warehouseUtils';
import { Printer, X, QrCode, Tag, SlidersHorizontal, Check, RotateCcw } from 'lucide-react';

interface FabricLabelPrintModalProps {
  labels: FabricLabel[];
  onClose: () => void;
}

const FONT_SCALE_MULT: Record<LabelFontScale, number> = {
  sm: 0.88,
  md: 1,
  lg: 1.14,
};

const FIELD_TOGGLES: { key: keyof LabelTemplateSettings; label: string }[] = [
  { key: 'showCompanyName', label: 'نام شرکت / برند' },
  { key: 'showProductTitle', label: 'نام کالا / پارچه' },
  { key: 'showProductCode', label: 'کد کالا' },
  { key: 'showPackageType', label: 'نوع بسته‌بندی (طاقه/کامپکت)' },
  { key: 'showWeightKg', label: 'وزن دقیق (کیلوگرم)' },
  { key: 'showColor', label: 'رنگ / کد رنگ' },
  { key: 'showLotNumber', label: 'شماره پارت / لات' },
  { key: 'showWarehouse', label: 'نام / مسیر انبار' },
  { key: 'showReceiptNumber', label: 'شماره رسید انبار' },
  { key: 'showEntryDate', label: 'تاریخ ورود' },
  { key: 'showSupplier', label: 'تامین‌کننده' },
  { key: 'showReferenceCode', label: 'کد ارجاع (زیر بارکد)' },
  { key: 'showNotes', label: 'توضیحات' },
];

export const FabricLabelPrintModal: React.FC<FabricLabelPrintModalProps> = ({
  labels,
  onClose,
}) => {
  const { settings, updateSettings, warehouses } = useAccounting();
  const [showDesigner, setShowDesigner] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [barMap, setBarMap] = useState<Record<string, string>>({});

  const template: LabelTemplateSettings = useMemo(
    () => ({ ...DEFAULT_LABEL_TEMPLATE, ...(settings.labelTemplate || {}) }),
    [settings.labelTemplate]
  );

  const [draft, setDraft] = useState<LabelTemplateSettings>(template);

  useEffect(() => {
    setDraft(template);
  }, [template]);

  useEffect(() => {
    let active = true;
    const loadCodes = async () => {
      const qrEntries = await Promise.all(
        labels.map(async (lbl) => [lbl.id, await generateQrDataUrl(lbl.qrCode, 220)] as const)
      );
      const nextBar: Record<string, string> = {};
      labels.forEach((lbl) => {
        nextBar[lbl.id] = generateBarcode128DataUrl(lbl.qrCode);
      });
      if (active) {
        const nextQr: Record<string, string> = {};
        qrEntries.forEach(([id, url]) => {
          nextQr[id] = url;
        });
        setQrMap(nextQr);
        setBarMap(nextBar);
      }
    };
    void loadCodes();
    return () => {
      active = false;
    };
  }, [labels]);

  const activeTpl = draft;
  const scale = FONT_SCALE_MULT[activeTpl.fontScale] || 1;
  const previewPxPerMm = activeTpl.widthMm <= 60 ? 5.2 : activeTpl.widthMm <= 85 ? 4.4 : 3.8;
  const cardW = Math.round(activeTpl.widthMm * previewPxPerMm);
  const cardH = Math.round(activeTpl.heightMm * previewPxPerMm);

  const handleSaveTemplate = () => {
    updateSettings({ labelTemplate: draft });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handlePreset = (presetId: string) => {
    const p = LABEL_SIZE_PRESETS.find((x) => x.id === presetId);
    if (!p) {
      setDraft((d) => ({ ...d, presetId: 'custom' }));
      return;
    }
    setDraft((d) => ({ ...d, presetId: p.id, widthMm: p.widthMm, heightMm: p.heightMm }));
  };

  const toggleField = (key: keyof LabelTemplateSettings) => {
    setDraft((d) => ({ ...d, [key]: !d[key] }));
  };

  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const handleThermalPrint = () => {
    const tpl = draft;
    const wMm = Math.max(30, Math.min(200, Number(tpl.widthMm) || 80));
    const hMm = Math.max(20, Math.min(200, Number(tpl.heightMm) || 50));
    const sc = FONT_SCALE_MULT[tpl.fontScale] || 1;
    const compact = tpl.layoutStyle === 'compact' || hMm <= 36;
    const qrMm = Math.min(Math.max(hMm * (tpl.barcodeMode === 'both' ? 0.42 : 0.62), 14), Math.min(wMm * 0.36, 36));

    const stickersHtml = labels
      .map((lbl) => {
        const refCode = getLabelReferenceCode(lbl);
        const whPath = lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses) || '-';
        const pkgText = lbl.packageType === 'roll' ? 'طاقه' : 'کامپکت';
        const qrSrc = qrMap[lbl.id] || '';
        const barSrc = barMap[lbl.id] || '';

        const headerHtml =
          tpl.showCompanyName || tpl.showPackageType
            ? `<div class="lbl-head ${tpl.layoutStyle === 'modern' ? 'modern-head' : ''}">
                ${tpl.showCompanyName ? `<span class="lbl-co">${escapeHtml(settings.companyName || 'حسابداری مِه')}</span>` : '<span></span>'}
                ${tpl.showPackageType ? `<span class="lbl-pkg">${pkgText}</span>` : ''}
              </div>`
            : '';

        const metaLines: string[] = [];
        if (tpl.showProductCode && lbl.productCode) metaLines.push(`<span>کد: <b>${escapeHtml(lbl.productCode)}</b></span>`);
        if (tpl.showLotNumber && lbl.lotNumber) metaLines.push(`<span>لات: <b dir="ltr">${escapeHtml(lbl.lotNumber)}</b></span>`);
        if (tpl.showReceiptNumber && lbl.receiptNumber) metaLines.push(`<span>رسید: <b>#${lbl.receiptNumber}</b></span>`);
        if (tpl.showEntryDate) metaLines.push(`<span>تاریخ: <b>${escapeHtml(lbl.entryDate)}</b></span>`);

        const infoHtml = `
          <div class="lbl-info">
            ${headerHtml}
            ${tpl.showProductTitle ? `<div class="lbl-title">${escapeHtml(lbl.productTitle)}</div>` : ''}
            ${
              tpl.showColor || tpl.showWeightKg
                ? `<div class="lbl-pills">
                    ${
                      tpl.showColor
                        ? `<div class="lbl-pill">${
                            lbl.colorCode ? `<span class="dot" style="background:${escapeHtml(lbl.colorCode)}"></span>` : ''
                          }<span>${escapeHtml(lbl.colorName)}</span></div>`
                        : ''
                    }
                    ${
                      tpl.showWeightKg
                        ? `<div class="lbl-weight" dir="ltr">${Number(lbl.weightKg).toFixed(2)} kg</div>`
                        : ''
                    }
                  </div>`
                : ''
            }
            ${
              tpl.showWeightKg && lbl.grossWeightKg && lbl.tareWeightKg
                ? `<div class="lbl-line" style="font-size:${compact ? '6.2pt' : '7pt'};color:#374151;">ناخالص: <b dir="ltr">${Number(lbl.grossWeightKg).toFixed(2)}</b> • کسر: <b dir="ltr">${Number(lbl.tareWeightKg).toFixed(2)}</b> kg</div>`
                : ''
            }
            ${tpl.showWarehouse ? `<div class="lbl-line">انبار: <b>${escapeHtml(whPath)}</b></div>` : ''}
            ${tpl.showSupplier && lbl.supplierName ? `<div class="lbl-line">تامین‌کننده: <b>${escapeHtml(lbl.supplierName)}</b></div>` : ''}
            ${metaLines.length > 0 ? `<div class="lbl-meta">${metaLines.join('')}</div>` : ''}
            ${tpl.showNotes && lbl.notes ? `<div class="lbl-note">${escapeHtml(lbl.notes)}</div>` : ''}
          </div>
        `;

        const isSameCode = refCode.trim().toUpperCase() === lbl.qrCode.trim().toUpperCase();
        const codeHtml = `
          <div class="lbl-codes">
            ${tpl.barcodeMode === 'qr' || tpl.barcodeMode === 'both' ? (qrSrc ? `<img class="lbl-qr" src="${qrSrc}" alt="QR" />` : '') : ''}
            ${tpl.barcodeMode === 'code128' || tpl.barcodeMode === 'both' ? (barSrc ? `<img class="lbl-bar" src="${barSrc}" alt="Barcode" />` : '') : ''}
            <div class="lbl-qr-text" dir="ltr">${escapeHtml(lbl.qrCode)}</div>
            ${tpl.showReferenceCode && !isSameCode ? `<div class="lbl-ref" dir="ltr">REF: ${escapeHtml(refCode)}</div>` : ''}
          </div>
        `;

        if (tpl.layoutStyle === 'compact') {
          return `<div class="sticker style-compact">${infoHtml}${codeHtml}</div>`;
        }
        return `<div class="sticker style-${tpl.layoutStyle}">${infoHtml}${codeHtml}</div>`;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>چاپ لیبل طاقه</title>
  <link rel="stylesheet" href="${typeof window !== 'undefined' ? window.location.origin : ''}/fonts/vazirmatn.css" />
  <style>
    @page { size: ${wMm}mm ${hMm}mm; margin: 0; }
    * { box-sizing: border-box; font-family: 'Vazirmatn', 'Tahoma', sans-serif; }
    body { margin: 0; padding: 0; background: #fff; color: #000; }
    .sticker {
      width: ${wMm}mm;
      height: ${hMm}mm;
      padding: ${compact ? '1.6mm' : '2.4mm'};
      border: ${tpl.layoutStyle === 'modern' ? '0.45mm solid #0F5C52' : '0.45mm solid #111'};
      display: flex;
      flex-direction: ${tpl.layoutStyle === 'compact' ? 'column' : 'row'};
      justify-content: space-between;
      align-items: stretch;
      gap: ${compact ? '1mm' : '2mm'};
      overflow: hidden;
      page-break-after: always;
      background: #fff;
    }
    .sticker:last-child { page-break-after: auto; }
    .lbl-info { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between; gap: 0.7mm; }
    .lbl-head { display: flex; align-items: center; justify-content: space-between; gap: 1mm; border-bottom: 0.25mm solid #cbd5e1; padding-bottom: 0.6mm; }
    .modern-head { background: #0F5C52; color: #fff; margin: -2.4mm -2.4mm 0.8mm -2.4mm; padding: 1.2mm 2.4mm; border: none; }
    .modern-head .lbl-co { color: #fff; }
    .modern-head .lbl-pkg { background: #fff; color: #0F5C52; }
    .lbl-co { font-size: ${(7.2 * sc).toFixed(1)}pt; font-weight: 800; color: #0F5C52; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .lbl-pkg { font-size: ${(6.2 * sc).toFixed(1)}pt; font-weight: 800; background: #111; color: #fff; padding: 0.2mm 1.3mm; border-radius: 0.8mm; white-space: nowrap; }
    .lbl-title { font-size: ${(9.2 * sc).toFixed(1)}pt; font-weight: 900; line-height: 1.2; overflow: hidden; }
    .lbl-pills { display: flex; align-items: center; gap: 1mm; flex-wrap: wrap; }
    .lbl-pill { display: inline-flex; align-items: center; gap: 0.8mm; background: #f1f5f9; border: 0.2mm solid #cbd5e1; border-radius: 0.8mm; padding: 0.3mm 1.2mm; font-size: ${(7.2 * sc).toFixed(1)}pt; font-weight: 700; }
    .dot { width: 2.2mm; height: 2.2mm; border-radius: 50%; border: 0.2mm solid #64748b; display: inline-block; }
    .lbl-weight { background: #ECF5F3; border: 0.25mm solid #0F5C52; color: #0B463E; border-radius: 0.8mm; padding: 0.3mm 1.4mm; font-size: ${(8.4 * sc).toFixed(1)}pt; font-weight: 900; }
    .lbl-line { font-size: ${(6.4 * sc).toFixed(1)}pt; color: #334155; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .lbl-meta { display: flex; flex-wrap: wrap; gap: 0.6mm 2mm; font-size: ${(6.1 * sc).toFixed(1)}pt; color: #334155; }
    .lbl-note { font-size: ${(5.8 * sc).toFixed(1)}pt; color: #475569; border-top: 0.2mm dashed #cbd5e1; padding-top: 0.4mm; overflow: hidden; }
    .lbl-codes {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.5mm;
      border-${tpl.layoutStyle === 'compact' ? 'top' : 'right'}: 0.25mm dashed #cbd5e1;
      padding-${tpl.layoutStyle === 'compact' ? 'top' : 'right'}: ${compact ? '1mm' : '1.6mm'};
      min-width: ${tpl.layoutStyle === 'compact' ? 'auto' : `${Math.round(qrMm + 4)}mm`};
    }
    .lbl-qr { width: ${qrMm.toFixed(1)}mm; height: ${qrMm.toFixed(1)}mm; object-fit: contain; }
    .lbl-bar { width: 100%; max-width: ${tpl.layoutStyle === 'compact' ? `${Math.round(wMm - 8)}mm` : `${Math.round(Math.max(qrMm + 6, wMm * 0.34))}mm`}; height: ${compact ? '7mm' : '9mm'}; object-fit: contain; }
    .lbl-qr-text { font-family: monospace; font-size: ${(5.6 * sc).toFixed(1)}pt; font-weight: 700; color: #111; line-height: 1.1; }
    .lbl-ref { font-family: monospace; font-size: ${(6.2 * sc).toFixed(1)}pt; font-weight: 900; color: #0F5C52; background: #ECF5F3; border: 0.2mm solid #C6E2DC; border-radius: 0.6mm; padding: 0.1mm 1.1mm; line-height: 1.2; }
  </style>
</head>
<body>${stickersHtml}</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '-9999px';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      window.print();
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    const go = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 2500);
      }
    };
    if (doc.fonts?.ready) {
      doc.fonts.ready.then(() => setTimeout(go, 180));
    } else {
      setTimeout(go, 350);
    }
  };

  return (
    <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-6xl max-h-[96dvh] sm:max-h-[93dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 py-3 border-b border-[#E5E5DF] flex flex-wrap items-center justify-between gap-2 bg-[#FBFBF9] text-[#171717] rounded-t-2xl shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm">طراحی و چاپ لیبل طاقه / کامپکت پارچه</h3>
              <p className="text-[11px] text-[#5C5C57]">
                {labels.length} برچسب • اندازه {activeTpl.widthMm}×{activeTpl.heightMm} میلی‌متر • همراه با کد ارجاع قابل رهگیری
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowDesigner((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition ${
                showDesigner
                  ? 'bg-[#ECF5F3] text-[#0F5C52] border-[#0F5C52]/40'
                  : 'bg-white text-[#171717] border-[#D4D4CC] hover:bg-[#F2F2EE]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{showDesigner ? 'بستن تنظیمات لیبل' : 'طراحی و تنظیم لیبل'}</span>
            </button>
            <button
              type="button"
              onClick={handleThermalPrint}
              className="px-4 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ لیبل‌ها</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-hidden flex flex-col lg:flex-row">
          {/* Designer Sidebar */}
          {showDesigner && (
            <div className="lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-l border-[#E5E5DF] bg-[#FBFBF9] p-3.5 overflow-y-auto space-y-4 text-xs max-h-[42dvh] lg:max-h-none">
              {/* Size Preset */}
              <div className="space-y-1.5">
                <label className="font-bold text-[#171717] block">اندازه لیبل (میلی‌متر)</label>
                <select
                  value={draft.presetId}
                  onChange={(e) => handlePreset(e.target.value)}
                  className="w-full bg-white border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg px-2.5 py-2 text-xs font-semibold outline-none"
                >
                  {LABEL_SIZE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                  <option value="custom">اندازه سفارشی (دلخواه)</option>
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[10.5px] text-[#5C5C57] block mb-0.5">عرض (mm)</span>
                    <input
                      type="number"
                      min={30}
                      max={200}
                      value={draft.widthMm}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, presetId: 'custom', widthMm: Math.max(30, Math.min(200, Number(e.target.value) || 80)) }))
                      }
                      className="w-full bg-white border border-[#D4D4CC] rounded-lg px-2 py-1.5 font-mono text-center outline-none focus:border-[#0F5C52]"
                    />
                  </div>
                  <div>
                    <span className="text-[10.5px] text-[#5C5C57] block mb-0.5">ارتفاع (mm)</span>
                    <input
                      type="number"
                      min={20}
                      max={200}
                      value={draft.heightMm}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, presetId: 'custom', heightMm: Math.max(20, Math.min(200, Number(e.target.value) || 50)) }))
                      }
                      className="w-full bg-white border border-[#D4D4CC] rounded-lg px-2 py-1.5 font-mono text-center outline-none focus:border-[#0F5C52]"
                    />
                  </div>
                </div>
              </div>

              {/* Barcode Type */}
              <div className="space-y-1.5">
                <label className="font-bold text-[#171717] block">نوع بارکد روی لیبل</label>
                <div className="grid grid-cols-3 gap-1">
                  {([
                    { id: 'qr', label: 'QR Code' },
                    { id: 'code128', label: 'بارکد خطی' },
                    { id: 'both', label: 'هر دو' },
                  ] as { id: LabelBarcodeMode; label: string }[]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, barcodeMode: opt.id }))}
                      className={`py-1.5 rounded-lg font-bold border transition ${
                        draft.barcodeMode === opt.id
                          ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                          : 'bg-white text-[#5C5C57] border-[#D4D4CC] hover:text-[#171717]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Layout Style */}
              <div className="space-y-1.5">
                <label className="font-bold text-[#171717] block">نوع نمایش / چیدمان</label>
                <div className="grid grid-cols-3 gap-1">
                  {([
                    { id: 'classic', label: 'کلاسیک' },
                    { id: 'modern', label: 'مدرن' },
                    { id: 'compact', label: 'فشرده' },
                  ] as { id: LabelLayoutStyle; label: string }[]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, layoutStyle: opt.id }))}
                      className={`py-1.5 rounded-lg font-bold border transition ${
                        draft.layoutStyle === opt.id
                          ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                          : 'bg-white text-[#5C5C57] border-[#D4D4CC] hover:text-[#171717]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Font Scale */}
              <div className="space-y-1.5">
                <label className="font-bold text-[#171717] block">اندازه فونت</label>
                <div className="grid grid-cols-3 gap-1">
                  {([
                    { id: 'sm', label: 'کوچک' },
                    { id: 'md', label: 'متوسط' },
                    { id: 'lg', label: 'بزرگ' },
                  ] as { id: LabelFontScale; label: string }[]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, fontScale: opt.id }))}
                      className={`py-1.5 rounded-lg font-bold border transition ${
                        draft.fontScale === opt.id
                          ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                          : 'bg-white text-[#5C5C57] border-[#D4D4CC] hover:text-[#171717]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Visible Fields */}
              <div className="space-y-1.5">
                <label className="font-bold text-[#171717] block">اطلاعات قابل نمایش روی لیبل</label>
                <div className="grid grid-cols-1 gap-1 bg-white border border-[#E5E5DF] rounded-xl p-2">
                  {FIELD_TOGGLES.map((f) => (
                    <label key={f.key} className="flex items-center gap-2 py-0.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(draft[f.key])}
                        onChange={() => toggleField(f.key)}
                        className="accent-[#0F5C52] w-3.5 h-3.5 rounded"
                      />
                      <span className="text-[#171717]">{f.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Save / Reset Actions */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  className="flex-1 py-2 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl font-bold flex items-center justify-center gap-1.5 transition"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{savedNotice ? 'ذخیره شد!' : 'ذخیره به عنوان پیش‌فرض'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDraft(DEFAULT_LABEL_TEMPLATE)}
                  title="بازگردانی تنظیمات پیش‌فرض"
                  className="p-2 bg-white hover:bg-[#EFEFEA] border border-[#D4D4CC] rounded-xl text-[#5C5C57]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Live Sticker Preview Grid */}
          <div className="flex-1 overflow-y-auto bg-[#EFEFEA]/70 p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-center gap-4">
              {labels.map((lbl) => {
                const whPath = lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses);
                const pkgText = lbl.packageType === 'roll' ? 'طاقه' : 'کامپکت';
                const refCode = getLabelReferenceCode(lbl);
                const isCompact = activeTpl.layoutStyle === 'compact' || activeTpl.heightMm <= 36;
                const isModern = activeTpl.layoutStyle === 'modern';

                return (
                  <div
                    key={lbl.id}
                    style={{ width: `${cardW}px`, minHeight: `${cardH}px` }}
                    className={`bg-white shadow-md rounded-lg overflow-hidden flex ${
                      isCompact ? 'flex-col' : 'flex-row'
                    } border-2 ${isModern ? 'border-[#0F5C52]' : 'border-slate-900'} max-w-full`}
                  >
                    {/* Info Side */}
                    <div className="flex-1 min-w-0 flex flex-col justify-between p-2.5 gap-1">
                      {(activeTpl.showCompanyName || activeTpl.showPackageType) && (
                        <div
                          className={`flex items-center justify-between gap-1.5 ${
                            isModern
                              ? 'bg-[#0F5C52] text-white -mx-2.5 -mt-2.5 px-2.5 py-1.5 mb-1'
                              : 'border-b border-slate-200 pb-1'
                          }`}
                        >
                          {activeTpl.showCompanyName ? (
                            <span
                              style={{ fontSize: `${10.5 * scale}px` }}
                              className={`font-extrabold truncate ${isModern ? 'text-white' : 'text-[#0F5C52]'}`}
                            >
                              {settings.companyName || 'حسابداری مِه'}
                            </span>
                          ) : (
                            <span />
                          )}
                          {activeTpl.showPackageType && (
                            <span
                              style={{ fontSize: `${9.5 * scale}px` }}
                              className={`font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5 shrink-0 ${
                                isModern ? 'bg-white text-[#0F5C52]' : 'bg-[#171717] text-white'
                              }`}
                            >
                              <Tag className="w-2.5 h-2.5" />
                              {pkgText}
                            </span>
                          )}
                        </div>
                      )}

                      {activeTpl.showProductTitle && (
                        <div
                          style={{ fontSize: `${13.5 * scale}px` }}
                          className="font-black text-slate-950 leading-tight truncate"
                        >
                          {lbl.productTitle}
                        </div>
                      )}

                      {(activeTpl.showColor || activeTpl.showWeightKg) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {activeTpl.showColor && (
                            <div
                              style={{ fontSize: `${10.5 * scale}px` }}
                              className="bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 flex items-center gap-1 font-bold text-slate-800"
                            >
                              {lbl.colorCode && (
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-slate-400 shrink-0"
                                  style={{ backgroundColor: lbl.colorCode }}
                                />
                              )}
                              <span>{lbl.colorName}</span>
                            </div>
                          )}
                          {activeTpl.showWeightKg && (
                            <div
                              dir="ltr"
                              style={{ fontSize: `${12 * scale}px` }}
                              className="bg-[#ECF5F3] border border-[#0F5C52]/50 rounded px-2 py-0.5 font-black text-[#0B463E] font-mono"
                            >
                              {Number(lbl.weightKg).toFixed(2)} kg
                            </div>
                          )}
                        </div>
                      )}

                      <div style={{ fontSize: `${9.5 * scale}px` }} className="text-slate-600 space-y-0.5">
                        {activeTpl.showWeightKg && lbl.grossWeightKg && lbl.tareWeightKg ? (
                          <div className="truncate text-[0.95em] text-slate-700">
                            <strong>ناخالص:</strong> <span className="font-mono" dir="ltr">{Number(lbl.grossWeightKg).toFixed(2)} kg</span>
                            {' · '}
                            <strong>کسر:</strong> <span className="font-mono" dir="ltr">{Number(lbl.tareWeightKg).toFixed(2)} kg</span>
                          </div>
                        ) : null}
                        {activeTpl.showWarehouse && (
                          <div className="truncate">
                            <strong>انبار:</strong> {whPath || '-'}
                          </div>
                        )}
                        {activeTpl.showSupplier && lbl.supplierName && (
                          <div className="truncate">
                            <strong>تامین‌کننده:</strong> {lbl.supplierName}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono">
                          {activeTpl.showProductCode && lbl.productCode && <span>کد: {lbl.productCode}</span>}
                          {activeTpl.showLotNumber && lbl.lotNumber && <span>لات: {lbl.lotNumber}</span>}
                          {activeTpl.showReceiptNumber && lbl.receiptNumber && <span>رسید: #{lbl.receiptNumber}</span>}
                          {activeTpl.showEntryDate && <span>{lbl.entryDate}</span>}
                        </div>
                        {activeTpl.showNotes && lbl.notes && (
                          <div className="text-slate-500 border-t border-dashed border-slate-200 pt-0.5 truncate">
                            {lbl.notes}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Barcode / QR + Reference Code Side */}
                    <div
                      className={`shrink-0 flex flex-col items-center justify-center bg-white p-2 gap-1 ${
                        isCompact ? 'border-t border-dashed border-slate-300' : 'border-r border-dashed border-slate-300'
                      }`}
                    >
                      {(activeTpl.barcodeMode === 'qr' || activeTpl.barcodeMode === 'both') &&
                        (qrMap[lbl.id] ? (
                          <img
                            src={qrMap[lbl.id]}
                            alt={lbl.qrCode}
                            style={{
                              width: `${Math.round(Math.min(cardH * (activeTpl.barcodeMode === 'both' ? 0.42 : 0.6), 92))}px`,
                              height: `${Math.round(Math.min(cardH * (activeTpl.barcodeMode === 'both' ? 0.42 : 0.6), 92))}px`,
                            }}
                            className="object-contain"
                          />
                        ) : (
                          <div className="w-16 h-16 bg-slate-100 animate-pulse rounded" />
                        ))}

                      {(activeTpl.barcodeMode === 'code128' || activeTpl.barcodeMode === 'both') &&
                        barMap[lbl.id] && (
                          <img
                            src={barMap[lbl.id]}
                            alt={lbl.qrCode}
                            className={`object-contain ${isCompact ? 'w-44 h-9' : 'w-28 h-8'}`}
                          />
                        )}

                      {refCode.toUpperCase() !== lbl.qrCode.trim().toUpperCase() && (
                        <span
                          style={{ fontSize: `${8.5 * scale}px` }}
                          className="font-mono font-bold text-slate-900 leading-none"
                          dir="ltr"
                        >
                          {lbl.qrCode}
                        </span>
                      )}

                      {(activeTpl.showReferenceCode || refCode.toUpperCase() === lbl.qrCode.trim().toUpperCase()) && (
                        <span
                          style={{ fontSize: `${9 * scale}px` }}
                          className="font-mono font-black text-[#0F5C52] bg-[#ECF5F3] border border-[#C6E2DC] rounded px-1.5 py-0.5 leading-none"
                          dir="ltr"
                        >
                          {refCode}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
