import * as XLSX from 'xlsx';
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

/**
 * Generates and downloads a genuine RTL Excel (.xlsx) workbook with properly
 * structured tables, auto-filters, numeric cell formatting, column widths, and totals rows.
 */
export function exportStructuredExcel(
  fileName: string,
  sheets: ExcelSheetDefinition[]
): void {
  const wb = XLSX.utils.book_new();
  wb.Workbook = {
    Views: [{ RTL: true }],
  };

  const usedNames = new Set<string>();

  sheets.forEach((sheet) => {
    const colCount = Math.max(sheet.columns.length, 2);
    const aoa: (string | number)[][] = [];
    const merges: XLSX.Range[] = [];

    // Row 0: Company & Report Title
    aoa.push([`${sheet.companyName || 'حسابداری مِه'} — ${sheet.reportTitle}`]);
    merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } });

    // Row 1: Subtitle / Date
    const subText = [
      sheet.subtitle,
      `تاریخ تهیه گزارش: ${getCurrentShamsiDate()}`,
    ]
      .filter(Boolean)
      .join('  |  ');
    aoa.push([subText]);
    merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: colCount - 1 } });

    // Optional Metadata Rows (2 pairs per row)
    if (sheet.metaPairs && sheet.metaPairs.length > 0) {
      for (let i = 0; i < sheet.metaPairs.length; i += 2) {
        const pairA = sheet.metaPairs[i];
        const pairB = sheet.metaPairs[i + 1];
        const metaLine: (string | number)[] = [];
        metaLine.push(`${pairA.label}:`);
        metaLine.push(pairA.value);
        if (pairB) {
          if (colCount >= 5) metaLine.push('');
          metaLine.push(`${pairB.label}:`);
          metaLine.push(pairB.value);
        }
        aoa.push(metaLine);
      }
    }

    // Blank spacer row
    aoa.push([]);

    // Table Header Row
    const headerRowIndex = aoa.length;
    aoa.push(sheet.columns.map((c) => c.header));

    // Data Rows
    const dataStartRowIndex = aoa.length;
    sheet.rows.forEach((row) => {
      aoa.push(
        sheet.columns.map((col) => {
          const raw = row[col.key];
          if (raw === null || raw === undefined) return '';
          if ((col.format === 'number' || col.format === 'decimal') && typeof raw === 'number') {
            return Number.isFinite(raw) ? raw : 0;
          }
          return raw;
        })
      );
    });
    const dataEndRowIndex = aoa.length - 1;

    // Optional Totals Row
    let totalsRowIndex = -1;
    if (sheet.totalsRow) {
      totalsRowIndex = aoa.length;
      aoa.push(
        sheet.columns.map((col) => {
          const raw = sheet.totalsRow?.[col.key];
          if (raw === null || raw === undefined) return '';
          return raw;
        })
      );
    }

    // Optional Footer Note
    if (sheet.footerNote) {
      aoa.push([]);
      const footerIdx = aoa.length;
      aoa.push([sheet.footerNote]);
      merges.push({ s: { r: footerIdx, c: 0 }, e: { r: footerIdx, c: colCount - 1 } });
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = merges;
    (ws as Record<string, unknown>)['!views'] = [{ rightToLeft: true }];

    // Enable Excel AutoFilter on the table range
    if (sheet.rows.length > 0) {
      const startRef = XLSX.utils.encode_cell({ r: headerRowIndex, c: 0 });
      const endRef = XLSX.utils.encode_cell({
        r: Math.max(headerRowIndex, dataEndRowIndex),
        c: sheet.columns.length - 1,
      });
      ws['!autofilter'] = { ref: `${startRef}:${endRef}` };
    }

    // Apply numeric number formatting on data & totals cells
    const applyNumFormats = (rIdx: number) => {
      sheet.columns.forEach((col, cIdx) => {
        if (col.format !== 'number' && col.format !== 'decimal') return;
        const ref = XLSX.utils.encode_cell({ r: rIdx, c: cIdx });
        const cell = ws[ref];
        if (cell && typeof cell.v === 'number') {
          cell.t = 'n';
          cell.z = col.format === 'decimal' ? '#,##0.00' : '#,##0';
        }
      });
    };

    for (let r = dataStartRowIndex; r <= dataEndRowIndex; r++) {
      applyNumFormats(r);
    }
    if (totalsRowIndex >= 0) {
      applyNumFormats(totalsRowIndex);
    }

    // Auto-calculate clean column widths
    ws['!cols'] = sheet.columns.map((col, cIdx) => {
      let maxLen = col.width || Math.max(col.header.length + 4, 12);
      for (let r = dataStartRowIndex; r <= Math.min(dataEndRowIndex, dataStartRowIndex + 300); r++) {
        const val = aoa[r]?.[cIdx];
        if (val !== undefined && val !== null) {
          const strLen = String(val).length + 3;
          if (strLen > maxLen) maxLen = strLen;
        }
      }
      if (totalsRowIndex >= 0) {
        const tVal = aoa[totalsRowIndex]?.[cIdx];
        if (tVal !== undefined && tVal !== null) {
          maxLen = Math.max(maxLen, String(tVal).length + 4);
        }
      }
      return { wch: Math.min(Math.max(maxLen, 10), 46) };
    });

    const safeName = sanitizeSheetName(sheet.sheetName, usedNames);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  });

  const safeFile = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  XLSX.writeFile(wb, safeFile, { bookType: 'xlsx', compression: true });
}

export interface PdfReportDefinition {
  companyName: string;
  reportTitle: string;
  subtitle?: string;
  landscape?: boolean;
  metaPairs?: { label: string; value: string | number }[];
  summaryCards?: { label: string; value: string; tone?: 'default' | 'positive' | 'negative' | 'accent' }[];
  columns: ExportColumn[];
  rows: Record<string, string | number | null | undefined>[];
  totalsRow?: Record<string, string | number | null | undefined>;
  footerNote?: string;
  signatures?: [string, string];
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates an official A4 RTL printable PDF document inside a hidden iframe
 * (never uses window.open, zero popup blocks, crisp Vazirmatn Persian rendering).
 */
export function exportStructuredPdf(report: PdfReportDefinition): void {
  const orientation = report.landscape ? 'A4 landscape' : 'A4 portrait';
  const dateStr = getCurrentShamsiDate();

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
                  return `<td class="align-${col.align || 'right'} ${
                    isNumeric ? 'mono' : ''
                  }">${escapeHtml(text)}</td>`;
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

  const html = `<!DOCTYPE html>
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
      padding: 0;
      color: #171717;
      background: #ffffff;
      font-size: 10.5px;
      line-height: 1.5;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .doc-frame {
      border: 1.5px solid #171717;
      border-radius: 6px;
      padding: 12px 14px;
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 1.5px solid #171717;
      padding-bottom: 8px;
      margin-bottom: 10px;
      gap: 12px;
    }
    .company-name {
      font-size: 14px;
      font-weight: 800;
      color: #0F5C52;
    }
    .report-title {
      font-size: 14px;
      font-weight: 800;
      text-align: center;
      color: #171717;
    }
    .report-sub {
      font-size: 10px;
      color: #5C5C57;
      margin-top: 2px;
      text-align: center;
    }
    .header-meta {
      text-align: left;
      font-size: 10px;
      color: #3F3F3B;
      white-space: nowrap;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px 12px;
      background: #FBFBF9;
      border: 1px solid #D4D4CC;
      border-radius: 5px;
      padding: 7px 10px;
      margin-bottom: 10px;
      font-size: 10px;
    }
    .meta-label {
      color: #5C5C57;
    }
    .summary-strip {
      display: grid;
      grid-template-columns: repeat(${Math.min(Math.max(report.summaryCards?.length || 1, 1), 4)}, minmax(0, 1fr));
      border: 1px solid #D4D4CC;
      border-radius: 5px;
      overflow: hidden;
      margin-bottom: 10px;
      background: #FBFBF9;
    }
    .summary-cell {
      padding: 7px 10px;
      border-left: 1px solid #E5E5DF;
    }
    .summary-cell:last-child {
      border-left: none;
    }
    .summary-label {
      font-size: 9.5px;
      color: #5C5C57;
    }
    .summary-val {
      font-size: 12px;
      font-weight: 800;
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
      direction: ltr;
      text-align: right;
    }
    .tone-positive .summary-val { color: #15803D; }
    .tone-negative .summary-val { color: #B91C1C; }
    .tone-accent .summary-val { color: #0F5C52; }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #B8B8AF;
      font-size: 9.8px;
    }
    thead {
      display: table-header-group;
    }
    tfoot {
      display: table-row-group;
    }
    tr {
      page-break-inside: avoid;
    }
    th {
      background: #EFEFEA;
      color: #171717;
      font-weight: 700;
      padding: 6px 6px;
      border: 1px solid #C8C8C0;
      white-space: nowrap;
    }
    td {
      padding: 5px 6px;
      border: 1px solid #DFDFD8;
      vertical-align: middle;
    }
    tr.alt-row td {
      background: #FBFBF9;
    }
    tfoot td {
      background: #ECF5F3;
      color: #171717;
      font-weight: 800;
      border-top: 1.5px solid #0F5C52;
      padding: 6px 6px;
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
      padding: 6px 10px;
      background: #F7F7F5;
      border: 1px solid #E5E5DF;
      border-radius: 4px;
      font-size: 10px;
      color: #3F3F3B;
    }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-top: 22px;
      text-align: center;
      font-size: 10.5px;
      font-weight: 600;
      color: #3F3F3B;
    }
  </style>
</head>
<body>
  <div class="doc-frame">
    <div class="doc-header">
      <div>
        <div class="company-name">${escapeHtml(report.companyName || 'حسابداری مِه')}</div>
        <div style="font-size:9.5px;color:#5C5C57;">سیستم یکپارچه حسابداری و انبارداری</div>
      </div>
      <div>
        <div class="report-title">${escapeHtml(report.reportTitle)}</div>
        ${report.subtitle ? `<div class="report-sub">${escapeHtml(report.subtitle)}</div>` : ''}
      </div>
      <div class="header-meta">
        <div>تاریخ چاپ: <strong>${escapeHtml(dateStr)}</strong></div>
        <div>تعداد ردیف: <strong>${report.rows.length}</strong></div>
      </div>
    </div>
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
</body>
</html>`;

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
      }, 2000);
    }
  };

  if (iframe.contentDocument?.fonts?.ready) {
    iframe.contentDocument.fonts.ready.then(() => setTimeout(triggerPrint, 180));
  } else {
    setTimeout(triggerPrint, 350);
  }
}
