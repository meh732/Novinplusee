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
    if (s.includes('خروج') || s.includes('کسری') || s.includes('فروش') && !s.includes('برگشت')) return 'out';
    if (s.includes('ورود') || s.includes('رسید') || s.includes('مازاد') || s.includes('خرید') && !s.includes('برگشت')) return 'in';
  }
  return null;
}

function estimateCharWidth(val: unknown): number {
  if (val === null || val === undefined) return 0;
  const s = String(val);
  // Persian/Arabic glyphs render slightly wider in Tahoma inside Excel
  const persianCount = (s.match(/[\u0600-\u06FF]/g) || []).length;
  const otherCount = s.length - persianCount;
  return Math.ceil(persianCount * 1.28 + otherCount * 1.05);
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
 * bordered KPI metadata strip, full cell borders, zebra rows, semantic colored cells,
 * AutoFilter, frozen header row, real numeric formats, and print-ready A4 setup.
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
      properties: { defaultRowHeight: 22, tabColor: { argb: BRAND.teal } },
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

    // 1. Title Banner (Row 1)
    ws.mergeCells(1, 1, 1, colCount);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = `${sheet.companyName || 'حسابداری مِه'}  |  ${sheet.reportTitle}`;
    titleCell.font = { name: FONT_FAMILY, size: 13, bold: true, color: { argb: BRAND.white } };
    titleCell.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl', indent: 1 };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.teal } };
    ws.getRow(1).height = 34;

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
    subCell.font = { name: FONT_FAMILY, size: 9.5, bold: false, color: { argb: BRAND.tealDark } };
    subCell.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl', indent: 1 };
    subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tealSoft } };
    for (let c = 1; c <= colCount; c++) {
      ws.getCell(2, c).border = { bottom: TEAL_MED_BORDER, left: TEAL_THIN_BORDER, right: TEAL_THIN_BORDER };
    }
    ws.getRow(2).height = 24;

    let currentRow = 3;

    // 3. Styled Metadata / KPI Strip
    if (sheet.metaPairs && sheet.metaPairs.length > 0) {
      const pairs = sheet.metaPairs;
      const itemsPerRow = Math.min(pairs.length, colCount >= 8 ? 4 : colCount >= 4 ? 2 : 1);
      const span = Math.floor(colCount / itemsPerRow);
      for (let i = 0; i < pairs.length; i += itemsPerRow) {
        const chunk = pairs.slice(i, i + itemsPerRow);
        const r = ws.getRow(currentRow);
        r.height = 24;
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
          cell.value = `${pair.label}:  ${valDisplay}`;
          cell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: BRAND.ink } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.paperBg } };
          cell.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl', indent: 1 };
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
    ws.getRow(currentRow).height = 9;
    currentRow++;

    // 4. Table Header Row
    const headerRowIdx = currentRow;
    const headerRow = ws.getRow(headerRowIdx);
    headerRow.height = 28;
    sheet.columns.forEach((col, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = col.header;
      cell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: BRAND.white } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tealDark } };
      cell.alignment = {
        horizontal: col.align === 'left' ? 'left' : col.align === 'center' ? 'center' : 'right',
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

    // 5. Data Rows with Zebra Striping + Semantic Accents + Full Thin Borders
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
      ws.getRow(currentRow).height = 28;
      currentRow++;
    } else {
      sheet.rows.forEach((rowObj, rIdx) => {
        const row = ws.getRow(currentRow);
        row.height = 23;
        const isAlt = rIdx % 2 === 1;
        const defaultBg = isAlt ? BRAND.zebraBg : BRAND.white;

        sheet.columns.forEach((col, cIdx) => {
          const cell = row.getCell(cIdx + 1);
          const raw = rowObj[col.key];
          if (raw === null || raw === undefined || raw === '') {
            cell.value = '';
          } else if ((col.format === 'number' || col.format === 'decimal') && typeof raw === 'number' && Number.isFinite(raw)) {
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
            bgColor = BRAND.paperBg;
            textColor = BRAND.ink;
            isBold = true;
          }

          cell.font = {
            name: FONT_FAMILY,
            size: 9.2,
            bold: isBold,
            color: { argb: textColor },
          };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
          cell.alignment = {
            horizontal: col.align === 'left' ? 'left' : col.align === 'center' ? 'center' : 'right',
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

    // 6. Totals Row
    if (sheet.totalsRow) {
      const totRow = ws.getRow(currentRow);
      totRow.height = 26;
      sheet.columns.forEach((col, cIdx) => {
        const cell = totRow.getCell(cIdx + 1);
        const raw = sheet.totalsRow?.[col.key];
        if (raw === null || raw === undefined || raw === '') {
          cell.value = '';
        } else if ((col.format === 'number' || col.format === 'decimal') && typeof raw === 'number' && Number.isFinite(raw)) {
          cell.value = raw;
          cell.numFmt = col.format === 'decimal' ? '#,##0.00' : '#,##0';
        } else {
          cell.value = raw;
        }
        cell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: BRAND.tealDark } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tealSoft } };
        cell.alignment = {
          horizontal: col.align === 'left' ? 'left' : col.align === 'center' ? 'center' : 'right',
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
      footCell.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl', indent: 1 };
      for (let c = 1; c <= colCount; c++) {
        ws.getCell(currentRow, c).border = { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER };
      }
      ws.getRow(currentRow).height = 22;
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

    // Auto-calculate generous column widths (avoiding any clipped Persian labels)
    sheet.columns.forEach((col, cIdx) => {
      let maxW = Math.max(estimateCharWidth(col.header) + 4, col.width || 12);
      sheet.rows.slice(0, 400).forEach((rowObj) => {
        const v = rowObj[col.key];
        const w = estimateCharWidth(v) + 4;
        if (w > maxW) maxW = w;
      });
      if (sheet.totalsRow) {
        const tw = estimateCharWidth(sheet.totalsRow[col.key]) + 5;
        if (tw > maxW) maxW = tw;
      }
      ws.getColumn(cIdx + 1).width = Math.min(Math.max(maxW, 10), 44);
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

function buildStyledReportHtml(report: PdfReportDefinition, forCanvas = false): string {
  const orientation = report.landscape ? 'A4 landscape' : 'A4 portrait';
  const dateStr = getCurrentShamsiDate();
  const widthStyle = forCanvas ? (report.landscape ? 'width: 1122px;' : 'width: 794px;') : 'width: 100%;';

  const metaHtml =
    report.metaPairs && report.metaPairs.length > 0
      ? `<div class="meta-grid">${report.metaPairs
          .map(
            (m) =>
              `<div class="meta-item"><span class="meta-label">${escapeHtml(
                m.label
              )}:</span> <strong>${escapeHtml(String(m.value))}</strong></div>`
          )
          .join('')}</div>`
      : '';

  const summaryHtml =
    report.summaryCards && report.summaryCards.length > 0
      ? `<div class="summary-strip">${report.summaryCards
          .map(
            (c) =>
              `<div class="summary-cell tone-${c.tone || 'default'}">
                <div class="summary-label">${escapeHtml(c.label)}</div>
                <div class="summary-val">${escapeHtml(c.value)}</div>
              </div>`
          )
          .join('')}</div>`
      : '';

  const headHtml = `<tr>${report.columns
    .map(
      (col) =>
        `<th class="align-${col.align || 'right'}">${escapeHtml(col.header)}</th>`
    )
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
                  return `<td class="align-${col.align || 'right'} ${
                    isNumeric ? 'mono' : ''
                  } ${toneClass}">${escapeHtml(text)}</td>`;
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
          return `<td class="align-${col.align || 'right'} ${
            isNumeric ? 'mono' : ''
          }">${escapeHtml(text)}</td>`;
        })
        .join('')}</tr></tfoot>`
    : '';

  const sigHtml = report.signatures
    ? `<div class="signatures">
        <div>${escapeHtml(report.signatures[0])}</div>
        <div>${escapeHtml(report.signatures[1])}</div>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(report.reportTitle)} - ${escapeHtml(report.companyName)}</title>
  <link href="https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css" rel="stylesheet" />
  <style>
    @page {
      size: ${orientation};
      margin: 10mm;
    }
    * {
      box-sizing: border-box;
      font-family: 'Vazirmatn', 'Tahoma', 'Segoe UI', sans-serif;
    }
    body {
      margin: 0;
      padding: ${forCanvas ? '18px' : '0'};
      color: #171717;
      background: #ffffff;
      font-size: 10.5px;
      line-height: 1.5;
      ${widthStyle}
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .doc-frame {
      border: 1.5px solid #0F5C52;
      border-radius: 8px;
      overflow: hidden;
      background: #ffffff;
    }
    .doc-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #0F5C52;
      color: #ffffff;
      padding: 12px 16px;
      gap: 12px;
    }
    .company-name {
      font-size: 14.5px;
      font-weight: 800;
    }
    .company-sub {
      font-size: 9.5px;
      opacity: 0.88;
      margin-top: 2px;
    }
    .report-title {
      font-size: 14px;
      font-weight: 800;
      text-align: center;
    }
    .report-sub {
      font-size: 9.8px;
      opacity: 0.9;
      margin-top: 2px;
      text-align: center;
    }
    .header-meta {
      text-align: left;
      font-size: 9.8px;
      white-space: nowrap;
      opacity: 0.95;
    }
    .doc-body {
      padding: 12px 14px 14px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px 12px;
      background: #FBFBF9;
      border: 1px solid #D4D4CC;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 10px;
      font-size: 10px;
    }
    .meta-label { color: #5C5C57; }
    .summary-strip {
      display: grid;
      grid-template-columns: repeat(${Math.min(Math.max(report.summaryCards?.length || 1, 1), 4)}, minmax(0, 1fr));
      border: 1px solid #C6E2DC;
      border-radius: 6px;
      overflow: hidden;
      margin-bottom: 10px;
      background: #ECF5F3;
    }
    .summary-cell {
      padding: 8px 10px;
      border-left: 1px solid #C6E2DC;
    }
    .summary-cell:last-child { border-left: none; }
    .summary-label { font-size: 9.5px; color: #0B463E; }
    .summary-val {
      font-size: 12px;
      font-weight: 800;
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
      direction: ltr;
      text-align: right;
    }
    .tone-positive .summary-val { color: #0F5C52; }
    .tone-negative .summary-val { color: #B91C1C; }
    .tone-accent .summary-val { color: #0B463E; }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #C6E2DC;
      font-size: 9.6px;
    }
    thead { display: table-header-group; }
    tfoot { display: table-row-group; }
    tr { page-break-inside: avoid; }
    th {
      background: #0B463E;
      color: #ffffff;
      font-weight: 700;
      padding: 7px 6px;
      border: 1px solid #1E6E63;
      white-space: nowrap;
    }
    td {
      padding: 5.5px 6px;
      border: 1px solid #DFDFD8;
      vertical-align: middle;
    }
    tr.alt-row td { background: #F7F8F7; }
    td.cell-in { background: #ECF5F3 !important; color: #0F5C52; font-weight: 700; }
    td.cell-out { background: #FEF2F2 !important; color: #B91C1C; font-weight: 700; }
    td.cell-transfer { background: #EFF6FF !important; color: #1D4ED8; font-weight: 700; }
    td.cell-balance { font-weight: 700; }
    tfoot td {
      background: #ECF5F3;
      color: #0B463E;
      font-weight: 800;
      border-top: 2px solid #0F5C52;
      border-bottom: 2px solid #0F5C52;
      padding: 7px 6px;
    }
    .align-right { text-align: right; }
    .align-center { text-align: center; }
    .align-left { text-align: left; }
    .mono {
      font-variant-numeric: tabular-nums;
      font-family: 'Vazirmatn', ui-monospace, monospace;
      white-space: nowrap;
    }
    .empty-cell {
      text-align: center;
      padding: 20px;
      color: #8A8A82;
    }
    .footer-note {
      margin-top: 10px;
      padding: 7px 10px;
      background: #FBFBF9;
      border: 1px solid #E5E5DF;
      border-radius: 5px;
      font-size: 9.8px;
      color: #3F3F3B;
    }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-top: 22px;
      padding-top: 10px;
      border-top: 1px dashed #D4D4CC;
      text-align: center;
      font-size: 10.5px;
      font-weight: 600;
      color: #3F3F3B;
    }
  </style>
</head>
<body>
  <div class="doc-frame">
    <div class="doc-banner">
      <div>
        <div class="company-name">${escapeHtml(report.companyName || 'حسابداری مِه')}</div>
        <div class="company-sub">سامانه یکپارچه حسابداری و انبارداری</div>
      </div>
      <div>
        <div class="report-title">${escapeHtml(report.reportTitle)}</div>
        ${report.subtitle ? `<div class="report-sub">${escapeHtml(report.subtitle)}</div>` : ''}
      </div>
      <div class="header-meta">
        <div>تاریخ گزارش: <strong>${escapeHtml(dateStr)}</strong></div>
        <div>تعداد ردیف: <strong>${report.rows.length}</strong></div>
      </div>
    </div>
    <div class="doc-body">
      ${metaHtml}
      ${summaryHtml}
      <table>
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
    iframe.contentDocument.fonts.ready.then(() => setTimeout(triggerPrint, 180));
  } else {
    setTimeout(triggerPrint, 350);
  }
}

/**
 * Directly generates and downloads a real PDF file (.pdf) with crisp RTL Persian
 * typography matching the «حسابداری مِه» visual design (never opens a print dialog).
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

    // Wait for fonts & layout
    await new Promise<void>((resolve) => {
      if (doc.fonts?.ready) {
        doc.fonts.ready.then(() => setTimeout(resolve, 250));
      } else {
        setTimeout(resolve, 450);
      }
    });

    const contentEl = doc.body;
    const fullHeight = Math.max(contentEl.scrollHeight, 400);
    iframe.style.height = `${fullHeight + 40}px`;

    const canvas = await html2canvas(contentEl, {
      scale: 2,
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
    const marginMm = 6;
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
      const imgData = pageCanvas.toDataURL('image/jpeg', 0.94);
      const sliceHeightMm = sliceHeightPx / pxPerMm;
      if (pageIndex > 0) pdf.addPage();
      pdf.addImage(imgData, 'JPEG', marginMm, marginMm, usableW, sliceHeightMm, undefined, 'FAST');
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
