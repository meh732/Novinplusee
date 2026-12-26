import { ChequeRecord, FinancialYearInfo, Invoice, InvoiceType } from '../types/accounting';

const PERSIAN_ARABIC_DIGITS = /[۰-۹٠-٩]/g;

export function normalizeNumberDigits(value?: string | null): string {
  if (!value) return '';
  return String(value).replace(PERSIAN_ARABIC_DIGITS, (d) => {
    const code = d.charCodeAt(0);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    return d;
  });
}

/**
 * Extracts a 4-digit Shamsi fiscal year (e.g. "1404") from a date string like "1404/05/12".
 */
export function extractFiscalYear(dateStr?: string | null): string {
  const norm = normalizeNumberDigits(dateStr).trim().replace(/-/g, '/');
  const match = norm.match(/^(\d{4})\//) || norm.match(/(\d{4})/);
  return match ? match[1] : '';
}

/**
 * Returns true if the record belongs to the target fiscal year.
 * If no target year is set, or the record has no parseable year, treats it as matching only when no year filter is active.
 */
export function isRecordInFiscalYear(dateStr?: string | null, activeFiscalYear?: string | null): boolean {
  const targetYear = extractFiscalYear(activeFiscalYear);
  if (!targetYear) return true;
  const recordYear = extractFiscalYear(dateStr);
  if (!recordYear) return true;
  return recordYear === targetYear;
}

/**
 * Standard sequence helper:
 * - Always starts from 1 (never 101 / 501 / 1001 / 3001).
 * - Resets to 1 in each new fiscal year unless `continueAcrossYears` is true.
 */
export function getNextSequenceNumber<R extends readonly any[]>(
  records: R,
  options: {
    getNumber: (record: R[number]) => number | undefined | null;
    getDate?: (record: R[number]) => string | undefined | null;
    activeFiscalYear?: string | null;
    continueAcrossYears?: boolean;
  }
): number {
  const { getNumber, getDate, activeFiscalYear, continueAcrossYears = false } = options;
  let maxNum = 0;

  for (const record of records) {
    if (!continueAcrossYears && getDate && activeFiscalYear) {
      if (!isRecordInFiscalYear(getDate(record), activeFiscalYear)) {
        continue;
      }
    }
    const raw = Number(getNumber(record));
    if (Number.isFinite(raw) && raw > maxNum) {
      maxNum = Math.floor(raw);
    }
  }

  return maxNum + 1;
}

/**
 * Computes the next invoice number for the given invoice type (`sales`, `purchase`, etc.).
 * - Starts from 1 per type in each fiscal year.
 * - If `continueAcrossYears` is enabled, scans both active invoices and archived invoices from closed fiscal years.
 */
export function getNextInvoiceNumber(
  invoices: Invoice[],
  options: {
    type: InvoiceType;
    activeFiscalYear?: string | null;
    continueAcrossYears?: boolean;
    financialYears?: FinancialYearInfo[];
  }
): number {
  const { type, activeFiscalYear, continueAcrossYears = false, financialYears = [] } = options;
  const targetYear = extractFiscalYear(activeFiscalYear);

  const pool: Invoice[] = [...invoices];
  if (continueAcrossYears && financialYears.length > 0) {
    for (const fy of financialYears) {
      if (fy.archiveSnapshot?.invoices?.length) {
        pool.push(...fy.archiveSnapshot.invoices);
      }
    }
  }

  let maxNum = 0;
  for (const inv of pool) {
    if (inv.type !== type) continue;
    if (!continueAcrossYears && targetYear && !isRecordInFiscalYear(inv.date, targetYear)) {
      continue;
    }
    const raw = Number(inv.invoiceNumber);
    if (Number.isFinite(raw) && raw > maxNum) {
      maxNum = Math.floor(raw);
    }
  }

  return maxNum + 1;
}

/**
 * Collects archived cheques from closed fiscal years (for continuous back-number mode).
 */
export function collectArchivedCheques(financialYears?: FinancialYearInfo[]): ChequeRecord[] {
  if (!financialYears?.length) return [];
  const list: ChequeRecord[] = [];
  for (const fy of financialYears) {
    if (fy.archiveSnapshot?.cheques?.length) {
      list.push(...fy.archiveSnapshot.cheques);
    }
  }
  return list;
}
