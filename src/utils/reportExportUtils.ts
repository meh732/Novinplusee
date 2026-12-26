import ExcelJS from 'exceljs';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { getCurrentShamsiDate } from './dateUtils';

export interface ExportColumn {
  header: string;
  key: string;
  align?: 'right' | 'center' | 'left';
  format?: 'text' | 'number' | 'decimal';
  width?: number;
}

export interface ExcelSheetDefinition {
  sheetName: string;
  companyName: string;
  reportTitle: string;
  subtitle?: string;
  metaPairs?: { label: string; value: string | number }[];
  columns: ExportColumn[];
  rows: Record<string, string | number | null | undefined>[];
  totalsRow?: Record<string, string | number | null | undefined>;
  useStaticTotals?: boolean;
  footerNote?: string;
}

export interface PdfReportDefinition {
  companyName: string;
  reportTitle: string;
  subtitle?: string;
  fileName?: string;
  landscape?: boolean;
  metaPairs?: { label: string; value: string | number }[];
  summaryCards?: { label: string; value: string; tone?: 'default' | 'positive' | 'negative' | 'accent' }[];
  columns: ExportColumn[];
  rows: Record<string, string | number | null | undefined>[];
  totalsRow?: Record<string, string | number | null | undefined>;
  footerNote?: string;
  signatures?: [string, string];
}

// Brand palette matching «حسابداری مِه»
const BRAND = {
  tealDark: 'FF0B463E',
  teal: 'FF0F5C52',
  tealSoft: 'FFECF5F3',
  tealBorder: 'FFC6E2DC',
  paperBg: 'FFFBFBF9',
  zebraBg: 'FFF7F8F7',
  border: 'FFD4D4CC',
  borderLight: 'FFE5E5DF',
  ink: 'FF171717',
  muted: 'FF5C5C57',
  white: 'FFFFFFFF',
  positiveText: 'FF0F5C52',
  positiveBg: 'FFECF5F3',
  negativeText: 'FFB91C1C',
  negativeBg: 'FFFEF2F2',
  amberText: 'FF92400E',
  amberBg: 'FFFFFBEB',
  blueText: 'FF1D4ED8',
  blueBg: 'FFEFF6FF',
};

const THIN_BORDER: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: BRAND.border } };
const TEAL_THIN_BORDER: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: BRAND.tealBorder } };
const TEAL_MED_BORDER: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: BRAND.teal } };

function resolveExcelHorizontalAlign(col: ExportColumn): 'left' | 'center' | 'right' {
  if (col.align === 'center') return 'center';
  if (col.format === 'number' || col.format === 'decimal') return 'center';
  if (col.align === 'left') return 'center';
  return 'right';
}

function sanitizeSheetName(name: string, usedNames: Set<string>): string {
  const cleaned = (name || 'گزارش')
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28);
  let candidate = cleaned || 'گزارش';
  let idx = 2;
  while (usedNames.has(candidate)) {
    candidate = `${cleaned.slice(0, 25)}_${idx}`;
    idx++;
  }
  usedNames.add(candidate);
  return candidate;
}

function sanitizeFileName(name: string, ext: string): string {
  const cleaned = (name || 'report')
    .replace(/[\\/*?:"<>|]/g, '-')
    .replace(/\s+/g, '-')
    .trim();
  const base = cleaned.toLowerCase().endsWith(ext)
    ? cleaned.slice(0, -ext.length)
    : cleaned;
  return `${base || 'report'}${ext}`;
}

function formatCellValueForDisplay(
  val: string | number | null | undefined,
  format?: ExportColumn['format']
): string {
  if (val === null || val === undefined || val === '') return '-';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '0';
    if (format === 'decimal') {
      return val.toLocaleString('en-US', {
        minimumFractionDigits: Number.isInteger(val) ? 0 : 2,
        maximumFractionDigits: 2,
      });
    }
    if (format === 'number') {
      return Math.round(val).toLocaleString('en-US');
    }
    return String(val);
  }
  return String(val);
}

function detectSemanticTone(col: ExportColumn, rawVal: string | number | null | undefined): 'in' | 'out' | 'transfer' | 'balance' | null {
  const h = col.header || '';
  const k = col.key || '';
  const s = typeof rawVal === 'string' ? rawVal : '';

  if (k === 'inQty' || k === 'inQuantity' || k === 'periodInQty' || h.includes('وارده') || h.includes('واریز')) {
    return typeof rawVal === 'number' && rawVal > 0 ? 'in' : null;
  }
  if (k === 'outQty' || k === 'outQuantity' || k === 'totalOutQty' || h.includes('صادره') || h.includes('برداشت')) {
    return typeof rawVal === 'number' && rawVal > 0 ? 'out' : null;
  }
  if (k === 'runningBalance' || k === 'currentStock' || k === 'remainingQuantity' || h.includes('مانده')) {
    if (typeof rawVal === 'number' && rawVal < 0) return 'out';
    return 'balance';
  }
  if (k === 'documentType' || k === 'movementLabel' || h.includes('نوع حرکت') || h.includes('شرح رویداد')) {
    if (s.includes('انتقال')) return 'transfer';
    if (s.includes('خروج') || s.includes('کسری') || (s.includes('فروش') && !s.includes('برگشت'))) return 'out';
    if (s.includes('ورود') || s.includes('رسید') || s.includes('مازاد') || (s.includes('خرید') && !s.includes('برگشت'))) return 'in';
  }
  return null;
}

function estimateCharWidth(val: unknown): number {
  if (val === null || val === undefined) return 0;
  const s = String(val);
  // Persian/Arabic glyphs render slightly wider in Tahoma inside Excel
  const persianCount = (s.match(/[\u0600-\u06FF]/g) || []).length;
  const otherCount = s.length - persianCount;
  return Math.ceil(persianCount * 1.32 + otherCount * 1.08);
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (a.parentNode) a.parentNode.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Generates and downloads a richly styled, genuine RTL Excel (.xlsx) workbook
 * matching the «حسابداری مِه» visual design: deep teal header banner, sage subtitle,
 * centered KPI metadata strip, crisp full cell borders, zebra rows, semantic colors,
 * AutoFilter, frozen header row, live formulas (SUBTOTAL & running balance), and A4 print setup.
 */
export async function exportStructuredExcel(
  fileName: string,
  sheets: ExcelSheetDefinition[]
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'حسابداری مِه';
  wb.created = new Date();
  wb.views = [
    {
      x: 0,
      y: 0,
      width: 24000,
      height: 14000,
      firstSheet: 0,
      activeTab: 0,
      visibility: 'visible',
    },
  ];

  const usedNames = new Set<string>();
  const dateStr = getCurrentShamsiDate();
  const FONT_FAMILY = 'Tahoma';

  sheets.forEach((sheet) => {
    const safeName = sanitizeSheetName(sheet.sheetName, usedNames);
    const colCount = Math.max(sheet.columns.length, 2);

    const ws = wb.addWorksheet(safeName, {
      views: [{ rightToLeft: true, showGridLines: true }],
      properties: { defaultRowHeight: 23, tabColor: { argb: BRAND.teal } },
      pageSetup: {
        orientation: colCount >= 7 ? 'landscape' : 'portrait',
        paperSize: 9, // A4
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        horizontalCentered: true,
        margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
      },
    });

    // 1. Title Banner (Row 1) — centered for balanced executive header
    ws.mergeCells(1, 1, 1, colCount);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = `${sheet.companyName || 'حسابداری مِه'}   |   ${sheet.reportTitle}`;
    titleCell.font = { name: FONT_FAMILY, size: 12.5, bold: true, color: { argb: BRAND.white } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl', wrapText: true };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.teal } };
    for (let c = 1; c <= colCount; c++) {
      ws.getCell(1, c).border = { top: TEAL_MED_BORDER, left: TEAL_THIN_BORDER, right: TEAL_THIN_BORDER };
    }
    ws.getRow(1).height = 36;

    // 2. Subtitle Bar (Row 2)
    ws.mergeCells(2, 1, 2, colCount);
    const subCell = ws.getCell(2, 1);
    subCell.value = [
      sheet.subtitle,
      `تاریخ تهیه گزارش: ${dateStr}`,
      `تعداد ردیف: ${sheet.rows.length}`,
    ]
      .filter(Boolean)
      .join('   •   ');
    subCell.font = { name: FONT_FAMILY, size: 9, bold: false, color: { argb: BRAND.tealDark } };
    subCell.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl', wrapText: true };
    subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tealSoft } };
    for (let c = 1; c <= colCount; c++) {
      ws.getCell(2, c).border = { bottom: TEAL_MED_BORDER, left: TEAL_THIN_BORDER, right: TEAL_THIN_BORDER };
    }
    ws.getRow(2).height = 25;

    let currentRow = 3;

    // 3. Styled Metadata / KPI Strip (centered, wrapped, richText label + bold value)
    if (sheet.metaPairs && sheet.metaPairs.length > 0) {
      const pairs = sheet.metaPairs;
      const itemsPerRow = Math.min(pairs.length, colCount >= 8 ? 4 : colCount >= 4 ? 2 : 1);
      const span = Math.floor(colCount / itemsPerRow);
      for (let i = 0; i < pairs.length; i += itemsPerRow) {
        const chunk = pairs.slice(i, i + itemsPerRow);
        const r = ws.getRow(currentRow);
        r.height = 27;
        let colCursor = 1;
        chunk.forEach((pair, idx) => {
          const endCol = idx === chunk.length - 1 ? colCount : Math.min(colCount, colCursor + span - 1);
          if (endCol > colCursor) {
            ws.mergeCells(currentRow, colCursor, currentRow, endCol);
          }
          const cell = ws.getCell(currentRow, colCursor);
          const valDisplay =
            typeof pair.value === 'number'
              ? pair.value.toLocaleString('en-US', { maximumFractionDigits: 2 })
              : String(pair.value);
          cell.value = {
            richText: [
              {
                text: `${pair.label}:  `,
                font: { name: FONT_FAMILY, size: 8.8, bold: false, color: { argb: BRAND.muted } },
              },
              {
                text: valDisplay,
                font: { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: BRAND.tealDark } },
              },
            ],
          };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.paperBg } };
          cell.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl', wrapText: true };
          for (let c = colCursor; c <= endCol; c++) {
            ws.getCell(currentRow, c).border = {
              top: THIN_BORDER,
              bottom: THIN_BORDER,
              left: THIN_BORDER,
              right: THIN_BORDER,
            };
          }
          colCursor = endCol + 1;
        });
        currentRow++;
      }
    }

    // Spacer Row
    ws.getRow(currentRow).height = 8;
    currentRow++;

    // Column letter helper (1 -> A, 27 -> AA)
    const colToLetter = (n: number): string => {
      let s = '';
      let num = n;
      while (num > 0) {
        const rem = (num - 1) % 26;
        s = String.fromCharCode(65 + rem) + s;
        num = Math.floor((num - 1) / 26);
      }
      return s;
    };

    const findColIdx = (keys: string[]): number =>
      sheet.columns.findIndex((c) => keys.includes(c.key));

    const inQtyIdx = findColIdx(['inQty', 'inQuantity', 'inflow']);
    const outQtyIdx = findColIdx(['outQty', 'outQuantity', 'outflow']);
    const runningBalIdx = findColIdx(['runningBalance', 'remainingQuantity']);
    const sumInitIdx = findColIdx(['initialStock']);
    const sumInIdx = findColIdx(['periodInQty']);
    const sumOutIdx = findColIdx(['totalOutQty']);
    const sumCurIdx = findColIdx(['currentStock']);

    const isMovementLedger =
      inQtyIdx >= 0 && outQtyIdx >= 0 && runningBalIdx >= 0;
    const isProductSummary =
      !isMovementLedger && sumInitIdx >= 0 && sumInIdx >= 0 && sumOutIdx >= 0 && sumCurIdx >= 0;

    // 4. Table Header Row (always centered horizontally & vertically)
    const headerRowIdx = currentRow;
    const headerRow = ws.getRow(headerRowIdx);
    headerRow.height = 35;
    sheet.columns.forEach((col, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = col.header;
      cell.font = { name: FONT_FAMILY, size: 9.2, bold: true, color: { argb: BRAND.white } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tealDark } };
      cell.alignment = {
        horizontal: 'center',
        vertical: 'middle',
        wrapText: true,
        readingOrder: 'rtl',
      };
      cell.border = {
        top: TEAL_MED_BORDER,
        bottom: TEAL_MED_BORDER,
        left: { style: 'thin', color: { argb: 'FF1E6E63' } },
        right: { style: 'thin', color: { argb: 'FF1E6E63' } },
      };
    });
    currentRow++;

    // 5. Data Rows with Zebra Striping + Semantic Accents + Full Thin Borders + Live Balance Formulas
    const dataStartRowIdx = currentRow;
    if (sheet.rows.length === 0) {
      ws.mergeCells(currentRow, 1, currentRow, colCount);
      const emptyCell = ws.getCell(currentRow, 1);
      emptyCell.value = 'هیچ رکوردی برای نمایش وجود ندارد.';
      emptyCell.font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: BRAND.muted } };
      emptyCell.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl' };
      emptyCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.paperBg } };
      for (let c = 1; c <= colCount; c++) {
        ws.getCell(currentRow, c).border = { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER };
      }
      ws.getRow(currentRow).height = 30;
      currentRow++;
    } else {
      sheet.rows.forEach((rowObj, rIdx) => {
        const excelRow = currentRow;
        const row = ws.getRow(excelRow);
        row.height = 24;
        const isAlt = rIdx % 2 === 1;
        const defaultBg = isAlt ? BRAND.zebraBg : BRAND.white;

        sheet.columns.forEach((col, cIdx) => {
          const cell = row.getCell(cIdx + 1);
          const raw = rowObj[col.key];
          const isNumeric =
            (col.format === 'number' || col.format === 'decimal') &&
            typeof raw === 'number' &&
            Number.isFinite(raw);

          if (isMovementLedger && cIdx === runningBalIdx && typeof raw === 'number' && Number.isFinite(raw)) {
            const inL = colToLetter(inQtyIdx + 1);
            const outL = colToLetter(outQtyIdx + 1);
            const balL = colToLetter(runningBalIdx + 1);
            const formula =
              rIdx === 0
                ? `${inL}${excelRow}-${outL}${excelRow}`
                : `${balL}${excelRow - 1}+${inL}${excelRow}-${outL}${excelRow}`;
            cell.value = { formula, result: raw };
            cell.numFmt = col.format === 'decimal' ? '#,##0.00' : '#,##0';
          } else if (isProductSummary && cIdx === sumCurIdx && typeof raw === 'number' && Number.isFinite(raw)) {
            const initL = colToLetter(sumInitIdx + 1);
            const inL = colToLetter(sumInIdx + 1);
            const outL = colToLetter(sumOutIdx + 1);
            cell.value = { formula: `${initL}${excelRow}+${inL}${excelRow}-${outL}${excelRow}`, result: raw };
            cell.numFmt = col.format === 'decimal' ? '#,##0.00' : '#,##0';
          } else if (raw === null || raw === undefined || raw === '') {
            cell.value = '';
          } else if (isNumeric) {
            cell.value = raw;
            cell.numFmt = col.format === 'decimal' ? '#,##0.00' : '#,##0';
          } else {
            cell.value = raw;
          }

          const tone = detectSemanticTone(col, raw);
          let bgColor = defaultBg;
          let textColor = BRAND.ink;
          let isBold = col.key === 'runningBalance' || col.key === 'currentStock' || col.key === 'code' || col.key === 'referenceCode';

          if (tone === 'in') {
            bgColor = BRAND.positiveBg;
            textColor = BRAND.positiveText;
            isBold = true;
          } else if (tone === 'out') {
            bgColor = BRAND.negativeBg;
            textColor = BRAND.negativeText;
            isBold = true;
          } else if (tone === 'transfer') {
            bgColor = BRAND.blueBg;
            textColor = BRAND.blueText;
            isBold = true;
          } else if (tone === 'balance') {
            bgColor = 'FFF4F9F8';
            textColor = BRAND.tealDark;
            isBold = true;
          }

          const hAlign = resolveExcelHorizontalAlign(col);
          cell.font = {
            name: FONT_FAMILY,
            size: 9.2,
            bold: isBold,
            color: { argb: textColor },
          };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
          cell.alignment = {
            horizontal: hAlign,
            vertical: 'middle',
            wrapText: true,
            readingOrder: col.format === 'number' || col.format === 'decimal' ? 'ltr' : 'rtl',
          };
          cell.border = {
            top: { style: 'thin', color: { argb: BRAND.borderLight } },
            bottom: { style: 'thin', color: { argb: BRAND.borderLight } },
            left: { style: 'thin', color: { argb: BRAND.border } },
            right: { style: 'thin', color: { argb: BRAND.border } },
          };
        });
        currentRow++;
      });
    }
    const dataEndRowIdx = currentRow - 1;

    // 6. Totals Row with Live Excel Formulas (=SUBTOTAL(9,...) & live net balance)
    if (sheet.totalsRow) {
      const totExcelRow = currentRow;
      const totRow = ws.getRow(totExcelRow);
      totRow.height = 28;
      const hasData = sheet.rows.length > 0 && dataEndRowIdx >= dataStartRowIdx;

      sheet.columns.forEach((col, cIdx) => {
        const cell = totRow.getCell(cIdx + 1);
        const raw = sheet.totalsRow?.[col.key];
        const colLetter = colToLetter(cIdx + 1);
        const isNumericTotal =
          (col.format === 'number' || col.format === 'decimal') &&
          typeof raw === 'number' &&
          Number.isFinite(raw);
        const isRunningBalCol = col.key === 'runningBalance' || col.key === 'remainingQuantity';

        if (!sheet.useStaticTotals && hasData && isMovementLedger && cIdx === runningBalIdx && isNumericTotal) {
          const inL = colToLetter(inQtyIdx + 1);
          const outL = colToLetter(outQtyIdx + 1);
          cell.value = { formula: `${inL}${totExcelRow}-${outL}${totExcelRow}`, result: raw };
          cell.numFmt = col.format === 'decimal' ? '#,##0.00' : '#,##0';
        } else if (!sheet.useStaticTotals && hasData && isNumericTotal && col.key !== 'idx' && !isRunningBalCol) {
          cell.value = {
            formula: `SUBTOTAL(9,${colLetter}${dataStartRowIdx}:${colLetter}${dataEndRowIdx})`,
            result: raw,
          };
          cell.numFmt = col.format === 'decimal' ? '#,##0.00' : '#,##0';
        } else if (raw === null || raw === undefined || raw === '') {
          cell.value = '';
        } else if (isNumericTotal) {
          cell.value = raw;
          cell.numFmt = col.format === 'decimal' ? '#,##0.00' : '#,##0';
        } else {
          cell.value = raw;
        }
        const hAlign = resolveExcelHorizontalAlign(col);
        cell.font = { name: FONT_FAMILY, size: 9.4, bold: true, color: { argb: BRAND.tealDark } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tealSoft } };
        cell.alignment = {
          horizontal: hAlign,
          vertical: 'middle',
          wrapText: true,
          readingOrder: col.format === 'number' || col.format === 'decimal' ? 'ltr' : 'rtl',
        };
        cell.border = {
          top: TEAL_MED_BORDER,
          bottom: { style: 'double', color: { argb: BRAND.teal } },
          left: TEAL_THIN_BORDER,
          right: TEAL_THIN_BORDER,
        };
      });
      currentRow++;
    }

    // 7. Footer Note
    if (sheet.footerNote) {
      ws.getRow(currentRow).height = 8;
      currentRow++;
      ws.mergeCells(currentRow, 1, currentRow, colCount);
      const footCell = ws.getCell(currentRow, 1);
      footCell.value = sheet.footerNote;
      footCell.font = { name: FONT_FAMILY, size: 9, italic: true, color: { argb: BRAND.muted } };
      footCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.paperBg } };
      footCell.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl', wrapText: true };
      for (let c = 1; c <= colCount; c++) {
        ws.getCell(currentRow, c).border = { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER };
      }
      ws.getRow(currentRow).height = 24;
    }

    // Auto-Filter & Freeze Header Row
    if (sheet.rows.length > 0) {
      ws.autoFilter = {
        from: { row: headerRowIdx, column: 1 },
        to: { row: dataEndRowIdx, column: colCount },
      };
    }
    ws.views = [
      {
        rightToLeft: true,
        showGridLines: true,
        state: 'frozen',
        ySplit: headerRowIdx,
        topLeftCell: `A${dataStartRowIdx}`,
      },
    ];

    // Auto-calculate generous column widths (including space for AutoFilter dropdown arrow)
    sheet.columns.forEach((col, cIdx) => {
      let maxW = Math.max(estimateCharWidth(col.header) + 8, col.width || 13);
      sheet.rows.slice(0, 400).forEach((rowObj) => {
        const v = rowObj[col.key];
        const w = estimateCharWidth(v) + 5;
        if (w > maxW) maxW = w;
      });
      if (sheet.totalsRow) {
        const tw = estimateCharWidth(sheet.totalsRow[col.key]) + 6;
        if (tw > maxW) maxW = tw;
      }
      ws.getColumn(cIdx + 1).width = Math.min(Math.max(maxW, 12), 48);
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, sanitizeFileName(fileName, '.xlsx'));
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveHtmlAlign(col: ExportColumn): 'right' | 'center' | 'left' {
  if (col.align === 'center') return 'center';
  if (col.format === 'number' || col.format === 'decimal') return 'center';
  if (col.align === 'left') return 'center';
  return 'right';
}

function buildStyledReportHtml(report: PdfReportDefinition, forCanvas = false): string {
  const orientation = report.landscape ? 'A4 landscape' : 'A4 portrait';
  const dateStr = getCurrentShamsiDate();
  const widthStyle = forCanvas ? (report.landscape ? 'width: 1122px;' : 'width: 794px;') : 'width: 100%;';

  // Use crisp semantic HTML <table> for metadata so html2canvas centers every cell accurately
  const metaPairs = report.metaPairs || [];
  let metaHtml = '';
  if (metaPairs.length > 0) {
    const perRow = Math.min(metaPairs.length, 4);
    const metaRows: string[] = [];
    for (let i = 0; i < metaPairs.length; i += perRow) {
      const chunk = metaPairs.slice(i, i + perRow);
      const tdWidth = `${Math.floor(100 / perRow)}%`;
      metaRows.push(
        `<tr>${chunk
          .map(
            (m) =>
              `<td style="width:${tdWidth};" class="meta-td">
                <span class="meta-label">${escapeHtml(m.label)}:</span>
                <strong class="meta-val">${escapeHtml(String(m.value))}</strong>
              </td>`
          )
          .join('')}</tr>`
      );
    }
    metaHtml = `<table class="meta-table"><tbody>${metaRows.join('')}</tbody></table>`;
  }

  // Use crisp <table> for summary KPI cards so Persian numbers + units keep natural RTL order ("25 کیلوگرم")
  const summaryCards = report.summaryCards || [];
  const summaryHtml =
    summaryCards.length > 0
      ? `<table class="summary-table"><tbody><tr>${summaryCards
          .map(
            (c) =>
              `<td class="summary-cell tone-${c.tone || 'default'}" style="width:${(
                100 / summaryCards.length
              ).toFixed(2)}%;">
                <div class="summary-label">${escapeHtml(c.label)}</div>
                <div class="summary-val">${escapeHtml(c.value)}</div>
              </td>`
          )
          .join('')}</tr></tbody></table>`
      : '';

  // All table headers centered for clean symmetry
  const headHtml = `<tr>${report.columns
    .map((col) => `<th class="align-center">${escapeHtml(col.header)}</th>`)
    .join('')}</tr>`;

  const bodyHtml =
    report.rows.length === 0
      ? `<tr><td colspan="${report.columns.length}" class="empty-cell">رکوردی برای نمایش وجود ندارد.</td></tr>`
      : report.rows
          .map(
            (row, rIdx) =>
              `<tr class="${rIdx % 2 === 1 ? 'alt-row' : ''}">${report.columns
                .map((col) => {
                  const text = formatCellValueForDisplay(row[col.key], col.format);
                  const isNumeric = col.format === 'number' || col.format === 'decimal';
                  const tone = detectSemanticTone(col, row[col.key]);
                  const toneClass = tone ? `cell-${tone}` : '';
                  const hAlign = resolveHtmlAlign(col);
                  return `<td class="align-${hAlign} ${
                    isNumeric ? 'mono num-cell' : ''
                  } ${toneClass}">${
                    isNumeric && text !== '-' ? `<bdi dir="ltr">${escapeHtml(text)}</bdi>` : escapeHtml(text)
                  }</td>`;
                })
                .join('')}</tr>`
          )
          .join('');

  const footHtml = report.totalsRow
    ? `<tfoot><tr>${report.columns
        .map((col) => {
          const val = report.totalsRow?.[col.key];
          const text =
            val === undefined || val === null || val === ''
              ? ''
              : formatCellValueForDisplay(val, col.format);
          const isNumeric = col.format === 'number' || col.format === 'decimal';
          const hAlign = resolveHtmlAlign(col);
          return `<td class="align-${hAlign} ${
            isNumeric ? 'mono num-cell' : ''
          }">${
            isNumeric && text ? `<bdi dir="ltr">${escapeHtml(text)}</bdi>` : escapeHtml(text)
          }</td>`;
        })
        .join('')}</tr></tfoot>`
    : '';

  const sigHtml = report.signatures
    ? `<table class="signatures-table"><tbody><tr>
        <td><div class="sig-line">${escapeHtml(report.signatures[0])}</div></td>
        <td><div class="sig-line">${escapeHtml(report.signatures[1])}</div></td>
      </tr></tbody></table>`
    : '';

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(report.reportTitle)} - ${escapeHtml(report.companyName)}</title>
  <link rel="stylesheet" href="${typeof window !== 'undefined' ? window.location.origin : ''}/fonts/vazirmatn.css" />
  <style>
    @page {
      size: ${orientation};
      margin: 10mm;
    }
    * {
      box-sizing: border-box;
      font-family: 'Vazirmatn', 'Tahoma', 'Segoe UI', sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    html, body {
      margin: 0;
      padding: ${forCanvas ? '16px' : '0'};
      color: #171717;
      background: #ffffff;
      font-size: 10.5px;
      line-height: 1.5;
      direction: rtl;
      ${widthStyle}
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
    .doc-frame {
      border: 1.5px solid #0F5C52;
      border-radius: 8px;
      overflow: hidden;
      background: #ffffff;
    }
    .banner-table {
      width: 100%;
      background: #0F5C52;
      color: #ffffff;
      border-bottom: 2px solid #0B463E;
    }
    .banner-table td {
      padding: 13px 16px;
      vertical-align: middle;
      border: none;
    }
    .banner-right {
      width: 24%;
      text-align: right;
    }
    .banner-center {
      width: 52%;
      text-align: center;
    }
    .banner-left {
      width: 24%;
      text-align: left;
      font-size: 9.8px;
      line-height: 1.7;
      white-space: nowrap;
    }
    .company-name {
      font-size: 14.5px;
      font-weight: 800;
      line-height: 1.4;
    }
    .company-sub {
      font-size: 9.5px;
      color: #DDF0EC;
      margin-top: 2px;
    }
    .report-title {
      font-size: 14px;
      font-weight: 800;
      line-height: 1.45;
      text-align: center;
    }
    .report-sub {
      font-size: 9.5px;
      color: #E6F4F1;
      margin-top: 3px;
      text-align: center;
    }
    .doc-body {
      padding: 12px 14px 14px;
    }
    .meta-table {
      width: 100%;
      margin-bottom: 10px;
      background: #FBFBF9;
      border: 1px solid #D4DCD9;
      border-collapse: collapse;
    }
    .meta-td {
      padding: 7px 10px;
      border: 1px solid #E2E8E5;
      text-align: center;
      vertical-align: middle;
      font-size: 9.8px;
      line-height: 1.5;
    }
    .meta-label {
      color: #5C5C57;
      margin-left: 4px;
    }
    .meta-val {
      color: #0B463E;
      font-weight: 700;
    }
    .summary-table {
      width: 100%;
      margin-bottom: 11px;
      border-collapse: collapse;
      border: 1px solid #B8D9D2;
      background: #ECF5F3;
    }
    .summary-cell {
      padding: 9px 10px;
      border: 1px solid #C6E2DC;
      text-align: center;
      vertical-align: middle;
    }
    .summary-label {
      font-size: 9.5px;
      font-weight: 600;
      color: #0B463E;
      line-height: 1.4;
    }
    .summary-val {
      font-size: 13px;
      font-weight: 800;
      margin-top: 3px;
      line-height: 1.4;
      direction: rtl;
      text-align: center;
      font-variant-numeric: tabular-nums;
      color: #171717;
    }
    .tone-positive .summary-val { color: #0F5C52; }
    .tone-negative .summary-val { color: #B91C1C; }
    .tone-accent .summary-val { color: #0B463E; }
    .data-table {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #0F5C52;
      font-size: 9.8px;
    }
    .data-table thead { display: table-header-group; }
    .data-table tfoot { display: table-row-group; }
    .data-table tr { page-break-inside: avoid; }
    .data-table th {
      background: #0B463E;
      color: #ffffff;
      font-weight: 700;
      font-size: 9.5px;
      line-height: 1.5;
      padding: 9px 6px;
      border: 1px solid #1C6B60;
      text-align: center;
      vertical-align: middle;
      white-space: normal;
    }
    .data-table td {
      padding: 7px 6px;
      line-height: 1.5;
      border: 1px solid #D4DCD9;
      vertical-align: middle;
      color: #171717;
    }
    .data-table tr.alt-row td { background: #F7FAF9; }
    .data-table td.cell-in { background: #ECF5F3; color: #0F5C52; font-weight: 700; }
    .data-table td.cell-out { background: #FEF2F2; color: #B91C1C; font-weight: 700; }
    .data-table td.cell-transfer { background: #EFF6FF; color: #1D4ED8; font-weight: 700; }
    .data-table td.cell-balance { background: #F4F9F8; color: #0B463E; font-weight: 700; }
    .data-table tfoot td {
      background: #ECF5F3;
      color: #0B463E;
      font-weight: 800;
      font-size: 9.8px;
      border-top: 2px solid #0F5C52;
      border-bottom: 2px solid #0F5C52;
      border-left: 1px solid #B8D9D2;
      border-right: 1px solid #B8D9D2;
      padding: 8px 6px;
      vertical-align: middle;
    }
    .align-right { text-align: right; padding-right: 8px; }
    .align-center { text-align: center; }
    .align-left { text-align: left; padding-left: 8px; }
    .mono {
      font-variant-numeric: tabular-nums;
      font-family: 'Vazirmatn', 'Tahoma', sans-serif;
      white-space: nowrap;
    }
    .num-cell {
      letter-spacing: 0.01em;
    }
    .empty-cell {
      text-align: center;
      padding: 22px;
      color: #8A8A82;
    }
    .footer-note {
      margin-top: 10px;
      padding: 8px 12px;
      background: #FBFBF9;
      border: 1px solid #DCE3E0;
      border-radius: 5px;
      font-size: 9.6px;
      color: #3F3F3B;
      text-align: center;
      line-height: 1.5;
    }
    .signatures-table {
      width: 100%;
      margin-top: 22px;
      border-top: 1px dashed #C8D2CE;
    }
    .signatures-table td {
      width: 50%;
      padding: 16px 20px 6px;
      text-align: center;
      vertical-align: middle;
      font-size: 10.2px;
      font-weight: 700;
      color: #3F3F3B;
      border: none;
    }
    .sig-line {
      display: inline-block;
      min-width: 190px;
      padding-bottom: 26px;
      border-bottom: 1px solid #CBD5D2;
    }
  </style>
</head>
<body>
  <div class="doc-frame">
    <table class="banner-table">
      <tbody>
        <tr>
          <td class="banner-right">
            <div class="company-name">${escapeHtml(report.companyName || 'حسابداری مِه')}</div>
            <div class="company-sub">سامانه یکپارچه حسابداری و انبارداری</div>
          </td>
          <td class="banner-center">
            <div class="report-title">${escapeHtml(report.reportTitle)}</div>
            ${report.subtitle ? `<div class="report-sub">${escapeHtml(report.subtitle)}</div>` : ''}
          </td>
          <td class="banner-left">
            <div>تاریخ گزارش: <strong>${escapeHtml(dateStr)}</strong></div>
            <div>تعداد ردیف: <strong>${report.rows.length}</strong></div>
          </td>
        </tr>
      </tbody>
    </table>
    <div class="doc-body">
      ${metaHtml}
      ${summaryHtml}
      <table class="data-table">
        <thead>${headHtml}</thead>
        <tbody>${bodyHtml}</tbody>
        ${footHtml}
      </table>
      ${report.footerNote ? `<div class="footer-note">${escapeHtml(report.footerNote)}</div>` : ''}
      ${sigHtml}
    </div>
  </div>
</body>
</html>`;
}

/**
 * Opens the browser print dialog directly with a crisp, styled RTL A4 document
 * (hidden iframe, zero popup blocks).
 */
export function printStructuredReport(report: PdfReportDefinition): void {
  const html = buildStyledReportHtml(report, false);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '-9999px';
  iframe.style.bottom = '-9999px';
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

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2500);
    }
  };

  if (iframe.contentDocument?.fonts?.ready) {
    iframe.contentDocument.fonts.ready.then(() => setTimeout(triggerPrint, 220));
  } else {
    setTimeout(triggerPrint, 450);
  }
}

/**
 * Directly generates and downloads a razor-sharp PDF file (.pdf) with crisp RTL Persian
 * typography using 3x lossless PNG canvas capture matching the «حسابداری مِه» design.
 * Falls back to printing only if canvas rendering fails in an unsupported environment.
 */
export async function exportStructuredPdf(report: PdfReportDefinition): Promise<void> {
  const targetWidthPx = report.landscape ? 1122 : 794;
  const html = buildStyledReportHtml(report, true);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-12000px';
  iframe.style.top = '0';
  iframe.style.width = `${targetWidthPx + 40}px`;
  iframe.style.height = '1200px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) throw new Error('Iframe unavailable');
    doc.open();
    doc.write(html);
    doc.close();

    // Ensure Vazirmatn weights load completely before rasterizing so text never shifts or blurs
    await new Promise<void>((resolve) => {
      const waitFonts = async () => {
        try {
          if (doc.fonts?.load) {
            await Promise.allSettled([
              doc.fonts.load('400 11px Vazirmatn'),
              doc.fonts.load('600 11px Vazirmatn'),
              doc.fonts.load('700 11px Vazirmatn'),
              doc.fonts.load('800 14px Vazirmatn'),
            ]);
          }
          if (doc.fonts?.ready) {
            await doc.fonts.ready;
          }
        } catch {
          // Proceed safely even if font API is restricted
        }
        setTimeout(resolve, 260);
      };
      void waitFonts();
    });

    const contentEl = doc.body;
    const fullHeight = Math.max(contentEl.scrollHeight, 360);
    iframe.style.height = `${fullHeight + 40}px`;

    // Use crisp 3x scale (safely clamped to prevent exceeding browser max canvas dimensions)
    const maxDim = Math.max(targetWidthPx, fullHeight);
    const captureScale = maxDim * 3 <= 14000 ? 3 : maxDim * 2 <= 14000 ? 2 : 1.5;

    const canvas = await html2canvas(contentEl, {
      scale: captureScale,
      useCORS: true,
      backgroundColor: '#ffffff',
      width: targetWidthPx,
      windowWidth: targetWidthPx,
      height: fullHeight,
      logging: false,
    });

    const orientation = report.landscape ? 'landscape' : 'portrait';
    const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const marginMm = 7;
    const usableW = pageW - marginMm * 2;
    const usableH = pageH - marginMm * 2;

    const imgDataW = canvas.width;
    const imgDataH = canvas.height;
    const pxPerMm = imgDataW / usableW;
    const pageSlicePx = Math.floor(usableH * pxPerMm);

    let yOffsetPx = 0;
    let pageIndex = 0;
    while (yOffsetPx < imgDataH) {
      const sliceHeightPx = Math.min(pageSlicePx, imgDataH - yOffsetPx);
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = imgDataW;
      pageCanvas.height = sliceHeightPx;
      const ctx = pageCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          canvas,
          0,
          yOffsetPx,
          imgDataW,
          sliceHeightPx,
          0,
          0,
          imgDataW,
          sliceHeightPx
        );
      }
      // Lossless PNG keeps Persian text and 1px table borders razor-sharp with zero JPEG halos
      const imgData = pageCanvas.toDataURL('image/png');
      const sliceHeightMm = sliceHeightPx / pxPerMm;
      if (pageIndex > 0) pdf.addPage();
      pdf.addImage(imgData, 'PNG', marginMm, marginMm, usableW, sliceHeightMm, undefined, 'FAST');
      yOffsetPx += sliceHeightPx;
      pageIndex++;
    }

    const rawName = report.fileName || `${report.reportTitle}-${getCurrentShamsiDate().replace(/\//g, '-')}.pdf`;
    pdf.save(sanitizeFileName(rawName, '.pdf'));
  } catch {
    printStructuredReport(report);
  } finally {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  }
}

async function rasterizeHtmlInIframe(
  html: string,
  targetWidthPx: number,
  preferredScale: number = 2
): Promise<HTMLCanvasElement> {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-12000px';
  iframe.style.top = '0';
  iframe.style.width = `${targetWidthPx + 40}px`;
  iframe.style.height = '1200px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) throw new Error('Iframe unavailable');
    doc.open();
    doc.write(html);
    doc.close();

    await new Promise<void>((resolve) => {
      const waitFonts = async () => {
        try {
          if (doc.fonts?.load) {
            await Promise.allSettled([
              doc.fonts.load('400 11px Vazirmatn'),
              doc.fonts.load('600 11px Vazirmatn'),
              doc.fonts.load('700 11px Vazirmatn'),
              doc.fonts.load('800 14px Vazirmatn'),
            ]);
          }
          if (doc.fonts?.ready) {
            await doc.fonts.ready;
          }
        } catch {
          // Proceed safely even if font API is restricted
        }
        setTimeout(resolve, 260);
      };
      void waitFonts();
    });

    const contentEl = doc.body;
    const fullHeight = Math.max(contentEl.scrollHeight, 240);
    iframe.style.height = `${fullHeight + 40}px`;

    const maxDim = Math.max(targetWidthPx, fullHeight);
    const captureScale =
      maxDim * preferredScale <= 10000
        ? preferredScale
        : maxDim * 2 <= 10000
        ? 2
        : maxDim * 1.5 <= 10000
        ? 1.5
        : 1;

    return await html2canvas(contentEl, {
      scale: captureScale,
      useCORS: true,
      backgroundColor: '#ffffff',
      width: targetWidthPx,
      windowWidth: targetWidthPx,
      height: fullHeight,
      logging: false,
    });
  } finally {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  }
}

function canvasToPdfBase64(canvas: HTMLCanvasElement, landscape: boolean = false): string {
  const orientation = landscape ? 'landscape' : 'portrait';
  const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginMm = 7;
  const usableW = pageW - marginMm * 2;
  const usableH = pageH - marginMm * 2;

  const imgDataW = canvas.width;
  const imgDataH = canvas.height;
  const pxPerMm = imgDataW / usableW;
  const pageSlicePx = Math.floor(usableH * pxPerMm);

  let yOffsetPx = 0;
  let pageIndex = 0;
  while (yOffsetPx < imgDataH) {
    const sliceHeightPx = Math.min(pageSlicePx, imgDataH - yOffsetPx);
    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = imgDataW;
    pageCanvas.height = sliceHeightPx;
    const ctx = pageCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, yOffsetPx, imgDataW, sliceHeightPx, 0, 0, imgDataW, sliceHeightPx);
    }
    const imgData = pageCanvas.toDataURL('image/png');
    const sliceHeightMm = sliceHeightPx / pxPerMm;
    if (pageIndex > 0) pdf.addPage();
    pdf.addImage(imgData, 'PNG', marginMm, marginMm, usableW, sliceHeightMm, undefined, 'FAST');
    yOffsetPx += sliceHeightPx;
    pageIndex++;
  }

  const dataUri = pdf.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  return commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : '';
}

/**
 * Renders standalone RTL HTML into a crisp PNG base64 string (without data URL prefix)
 * using local self-hosted Vazirmatn fonts for Telegram/Bale photo delivery.
 */
export async function renderHtmlToPngBase64(html: string, widthPx: number = 820): Promise<string> {
  const canvas = await rasterizeHtmlInIframe(html, widthPx, 2);
  let dataUrl = canvas.toDataURL('image/png');
  // Keep payload comfortably under Telegram/Bale photo limits (~9.5MB raw)
  if (dataUrl.length > 9_000_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  }
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
}

/**
 * Renders standalone RTL HTML into a multi-page A4 PDF base64 string (without data URL prefix).
 */
export async function renderHtmlToPdfBase64(
  html: string,
  landscape: boolean = false,
  widthPx?: number
): Promise<string> {
  const w = widthPx || (landscape ? 1122 : 794);
  const canvas = await rasterizeHtmlInIframe(html, w, 2);
  return canvasToPdfBase64(canvas, landscape);
}

/**
 * Renders a styled «حسابداری مِه» report directly into a PDF base64 string (without downloading).
 */
export async function exportStructuredPdfBase64(report: PdfReportDefinition): Promise<string> {
  const targetWidthPx = report.landscape ? 1122 : 794;
  const html = buildStyledReportHtml(report, true);
  const canvas = await rasterizeHtmlInIframe(html, targetWidthPx, 2);
  return canvasToPdfBase64(canvas, Boolean(report.landscape));
}

