import { ChequeRecord, ChequeStatus } from '../types/accounting';
import { getCurrentShamsiDate, gregorianToJalali, toPersianDigits } from './dateUtils';

export type ChequeSortField = 'dueDate' | 'amount' | 'bank' | 'backNumber' | 'chequeNumber';
export type ChequeSortDirection = 'asc' | 'desc';

export type ChequeAlertStageKey = 'stage1' | 'stage2' | 'stage3' | 'overdue';

export interface ChequeDueAlertInfo {
  stageKey: ChequeAlertStageKey;
  stageNumber: 1 | 2 | 3 | 4;
  stageTitle: string;
  shortLabel: string;
  urgency: 'low' | 'medium' | 'high' | 'critical';
  daysUntilDue: number;
  countdownText: string;
  thresholdDays: number;
  alreadySent: boolean;
}

export interface EvaluatedChequeAlert {
  cheque: ChequeRecord;
  alert: ChequeDueAlertInfo;
}

export const DEFAULT_CHEQUE_ALERT_STAGES: [number, number, number] = [7, 3, 0];

/**
 * Convert Persian/Arabic digits to Latin digits
 */
export function normalizeDigitsToEn(value: string | number | undefined | null): string {
  if (value === undefined || value === null) return '';
  const persian = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const arabic = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  let str = String(value);
  for (let i = 0; i < 10; i++) {
    str = str.replace(new RegExp(persian[i], 'g'), String(i));
    str = str.replace(new RegExp(arabic[i], 'g'), String(i));
  }
  return str;
}

/**
 * Clean Sayad ID to digits only (max 16 digits)
 */
export function cleanSayadId(raw: string | undefined | null): string {
  return normalizeDigitsToEn(raw || '').replace(/\D/g, '').slice(0, 16);
}

/**
 * Format 16-digit Sayad ID into clean 4-digit groups for display
 */
export function formatSayadId(raw: string | undefined | null): string {
  const digits = cleanSayadId(raw);
  if (!digits) return '';
  return digits.replace(/(\d{4})(?=\d)/g, '$1-');
}

/**
 * Compute next sequential back-number (پشت‌نمره) for a new cheque.
 * - Starts from 1 by standard.
 * - Resets to 1 in each new fiscal year unless `continueAcrossYears` is true.
 */
export function getNextChequeBackNumber(
  cheques: ChequeRecord[],
  options?: {
    activeFiscalYear?: string | null;
    continueAcrossYears?: boolean;
    archivedCheques?: ChequeRecord[];
  }
): string {
  const activeYear = options?.activeFiscalYear
    ? normalizeDigitsToEn(options.activeFiscalYear).match(/(\d{4})/)?.[1] || ''
    : '';
  const continueAcrossYears = options?.continueAcrossYears ?? false;
  const pool: ChequeRecord[] =
    continueAcrossYears && options?.archivedCheques?.length
      ? [...cheques, ...options.archivedCheques]
      : cheques;

  let maxNum = 0;
  for (const ch of pool) {
    if (!continueAcrossYears && activeYear) {
      const chDate = ch.issueDate || ch.createdAt || '';
      const chYear = normalizeDigitsToEn(chDate).match(/(\d{4})/)?.[1] || '';
      if (chYear && chYear !== activeYear) {
        continue;
      }
    }
    const clean = normalizeDigitsToEn(ch.backNumber || '').replace(/\D/g, '');
    const parsed = parseInt(clean, 10);
    if (!isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return String(maxNum + 1);
}

/**
 * Parse a Shamsi date string (YYYY/MM/DD or YYYY-MM-DD)
 */
export function parseShamsiDate(dateStr?: string | null): { year: number; month: number; day: number } | null {
  if (!dateStr) return null;
  const normalized = normalizeDigitsToEn(dateStr).trim().replace(/-/g, '/');
  const parts = normalized.split('/');
  if (parts.length !== 3) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (isNaN(year) || isNaN(month) || isNaN(day)) return null;
  if (year < 1300 || year > 1500 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/**
 * Exact Jalali to Gregorian conversion (inverse of gregorianToJalali in dateUtils.ts)
 */
export function jalaliToGregorian(jy: number, jm: number, jd: number): [number, number, number] {
  let gy = jy <= 979 ? 621 : 1600;
  let jYear = jy <= 979 ? jy : jy - 979;
  let days =
    365 * jYear +
    Math.floor(jYear / 33) * 8 +
    Math.floor(((jYear % 33) + 3) / 4) +
    78 +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);

  gy += 400 * Math.floor(days / 146097);
  days %= 146097;

  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }

  gy += 4 * Math.floor(days / 1461);
  days %= 1461;

  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }

  let gd = days + 1;
  const isLeap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const salA = [0, 31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  while (gm <= 12 && gd > salA[gm]) {
    gd -= salA[gm];
    gm++;
  }
  return [gy, gm, gd];
}

/**
 * Convert Shamsi date string to UTC day number for exact day difference calculations
 */
export function shamsiToEpochDay(dateStr?: string | null): number | null {
  const parsed = parseShamsiDate(dateStr);
  if (!parsed) return null;
  const [gy, gm, gd] = jalaliToGregorian(parsed.year, parsed.month, parsed.day);
  return Math.floor(Date.UTC(gy, gm - 1, gd) / 86400000);
}

/**
 * Exact number of calendar days from baseDateShamsi to targetDateShamsi
 * Positive = target is in the future (e.g., +3 means 3 days until due)
 * Zero = target is today
 * Negative = target is in the past (e.g., -2 means 2 days overdue)
 */
export function diffShamsiDays(targetDateShamsi: string, baseDateShamsi: string = getCurrentShamsiDate()): number | null {
  const targetDay = shamsiToEpochDay(targetDateShamsi);
  const baseDay = shamsiToEpochDay(baseDateShamsi);
  if (targetDay === null || baseDay === null) return null;
  return targetDay - baseDay;
}

/**
 * Convert UTC epoch day back to formatted Shamsi date string (YYYY/MM/DD)
 */
export function epochDayToShamsi(epochDay: number): string {
  const dt = new Date(epochDay * 86400000);
  const [jy, jm, jd] = gregorianToJalali(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  const mm = jm < 10 ? `0${jm}` : `${jm}`;
  const dd = jd < 10 ? `0${jd}` : `${jd}`;
  return `${jy}/${mm}/${dd}`;
}

/**
 * Exact numeric Shamsi date comparator for sorting
 */
export function compareShamsiDates(dateA?: string, dateB?: string): number {
  const dayA = shamsiToEpochDay(dateA);
  const dayB = shamsiToEpochDay(dateB);
  if (dayA !== null && dayB !== null) return dayA - dayB;
  if (dayA !== null) return -1;
  if (dayB !== null) return 1;
  return (dateA || '').localeCompare(dateB || '');
}

export interface ChequeRasRow {
  cheque: ChequeRecord;
  daysFromBase: number;
  weightedProduct: number;
}

export interface ChequeRasCalculation {
  isValidBaseDate: boolean;
  baseDate: string;
  count: number;
  totalAmount: number;
  weightedAverageDays: number;
  roundedDays: number;
  rasDateShamsi: string;
  durationSummary: string;
  earliestDueDate: string;
  latestDueDate: string;
  rows: ChequeRasRow[];
}

/**
 * Iranian Standard Ras-Giri (رأس‌گیری چک‌ها) Calculator
 * Computes weighted average maturity days & exact Shamsi Ras Date relative to any chosen Base Date.
 */
export function calculateChequesRas(
  selectedCheques: ChequeRecord[],
  baseDateShamsi: string = getCurrentShamsiDate()
): ChequeRasCalculation {
  const baseEpoch = shamsiToEpochDay(baseDateShamsi);
  if (baseEpoch === null || selectedCheques.length === 0) {
    return {
      isValidBaseDate: baseEpoch !== null,
      baseDate: baseDateShamsi,
      count: selectedCheques.length,
      totalAmount: selectedCheques.reduce((s, c) => s + (Number(c.amount) || 0), 0),
      weightedAverageDays: 0,
      roundedDays: 0,
      rasDateShamsi: baseDateShamsi,
      durationSummary: '۰ روز',
      earliestDueDate: '-',
      latestDueDate: '-',
      rows: [],
    };
  }

  let totalAmount = 0;
  let totalWeighted = 0;
  const rows: ChequeRasRow[] = [];

  for (const chq of selectedCheques) {
    const amt = Number(chq.amount) || 0;
    const dueEpoch = shamsiToEpochDay(chq.dueDate);
    const daysFromBase = dueEpoch !== null ? dueEpoch - baseEpoch : 0;
    const weightedProduct = amt * daysFromBase;
    totalAmount += amt;
    totalWeighted += weightedProduct;
    rows.push({
      cheque: chq,
      daysFromBase,
      weightedProduct,
    });
  }

  const weightedAverageDays = totalAmount > 0 ? totalWeighted / totalAmount : 0;
  const roundedDays = Math.round(weightedAverageDays);
  const rasDateShamsi = epochDayToShamsi(baseEpoch + roundedDays);

  const absDays = Math.abs(roundedDays);
  const months = Math.floor(absDays / 30);
  const remDays = absDays % 30;
  const signPrefix = roundedDays < 0 ? 'قبل از مبدا: ' : '';
  let durationSummary = '';
  if (absDays === 0) {
    durationSummary = 'هم‌تاریخ مبدا (۰ روز)';
  } else if (months > 0 && remDays > 0) {
    durationSummary = `${signPrefix}${toPersianDigits(months)} ماه و ${toPersianDigits(remDays)} روز (${toPersianDigits(absDays)} روز)`;
  } else if (months > 0) {
    durationSummary = `${signPrefix}${toPersianDigits(months)} ماه (${toPersianDigits(absDays)} روز)`;
  } else {
    durationSummary = `${signPrefix}${toPersianDigits(absDays)} روز`;
  }

  const sortedByDue = [...selectedCheques].sort((a, b) => compareShamsiDates(a.dueDate, b.dueDate));

  return {
    isValidBaseDate: true,
    baseDate: baseDateShamsi,
    count: selectedCheques.length,
    totalAmount,
    weightedAverageDays,
    roundedDays,
    rasDateShamsi,
    durationSummary,
    earliestDueDate: sortedByDue[0]?.dueDate || '-',
    latestDueDate: sortedByDue[sortedByDue.length - 1]?.dueDate || '-',
    rows,
  };
}

/**
 * Normalize 3-stage alert day thresholds into descending non-negative integers [stage1, stage2, stage3]
 */
export function normalizeChequeAlertStages(stages?: number[]): [number, number, number] {
  if (!Array.isArray(stages) || stages.length < 3) {
    return [...DEFAULT_CHEQUE_ALERT_STAGES] as [number, number, number];
  }
  const cleaned = stages
    .slice(0, 3)
    .map((n, idx) => {
      const parsed = Math.max(0, Math.min(90, Math.round(Number(n))));
      return isNaN(parsed) ? DEFAULT_CHEQUE_ALERT_STAGES[idx] : parsed;
    })
    .sort((a, b) => b - a);

  // Ensure strictly distinct descending thresholds when user inputs duplicates
  let [s1, s2, s3] = cleaned;
  if (s2 <= s3) s2 = s3 + 1;
  if (s1 <= s2) s1 = s2 + 1;
  return [s1, s2, s3];
}

/**
 * Check if a cheque still requires due-date monitoring (in safe or deposited at bank)
 */
export function isChequePendingDue(cheque: ChequeRecord): boolean {
  return cheque.status === 'pending' || cheque.status === 'deposited';
}

/**
 * Human-readable Persian label for all 6 Iranian cheque statuses
 */
export function getChequeStatusLabel(status: ChequeStatus, type: 'receive' | 'payment'): string {
  switch (status) {
    case 'pending':
      return type === 'receive' ? 'دریافت شده (نزد صندوق)' : 'صادره (در انتظار سررسید)';
    case 'deposited':
      return 'به حساب خوابانده شده';
    case 'passed':
      return type === 'receive' ? 'وصول شده' : 'پاس شده';
    case 'endorsed':
      return 'خرج شده (واگذار به غیر)';
    case 'bounced':
      return 'برگشت خورده';
    case 'returned':
      return 'مسترد شده';
    default:
      return 'نامشخص';
  }
}

/**
 * Human-readable countdown text for a due date
 */
export function formatDueCountdown(daysUntilDue: number): string {
  if (daysUntilDue < 0) {
    return `${toPersianDigits(Math.abs(daysUntilDue))} روز گذشته`;
  }
  if (daysUntilDue === 0) {
    return 'سررسید امروز';
  }
  if (daysUntilDue === 1) {
    return 'فردا (۱ روز مانده)';
  }
  return `${toPersianDigits(daysUntilDue)} روز مانده`;
}

/**
 * Evaluate which due-date alert stage (1, 2, 3, or overdue) a single cheque has reached
 */
export function getChequeDueAlertInfo(
  cheque: ChequeRecord,
  todayShamsi: string = getCurrentShamsiDate(),
  stageThresholds?: number[]
): ChequeDueAlertInfo | null {
  if (!isChequePendingDue(cheque)) return null;
  const daysUntilDue = diffShamsiDays(cheque.dueDate, todayShamsi);
  if (daysUntilDue === null) return null;

  const [s1, s2, s3] = normalizeChequeAlertStages(stageThresholds);
  const sentStages = cheque.sentReminderStages || [];
  const countdownText = formatDueCountdown(daysUntilDue);

  if (daysUntilDue < 0) {
    return {
      stageKey: 'overdue',
      stageNumber: 4,
      stageTitle: 'اخطار معوقه (سررسید گذشته)',
      shortLabel: 'معوقه',
      urgency: 'critical',
      daysUntilDue,
      countdownText,
      thresholdDays: -1,
      alreadySent: sentStages.includes('overdue'),
    };
  }

  if (daysUntilDue <= s3) {
    return {
      stageKey: 'stage3',
      stageNumber: 3,
      stageTitle: s3 === 0 ? 'مرحله ۳ — روز سررسید چک' : `مرحله ۳ — هشدار فوری (${toPersianDigits(s3)} روزه)`,
      shortLabel: s3 === 0 ? 'مرحله ۳ · امروز' : `مرحله ۳ · ${toPersianDigits(s3)} روزه`,
      urgency: 'high',
      daysUntilDue,
      countdownText,
      thresholdDays: s3,
      alreadySent: sentStages.includes('stage3'),
    };
  }

  if (daysUntilDue <= s2) {
    return {
      stageKey: 'stage2',
      stageNumber: 2,
      stageTitle: `مرحله ۲ — یادآوری نزدیک شدن سررسید (${toPersianDigits(s2)} روزه)`,
      shortLabel: `مرحله ۲ · ${toPersianDigits(s2)} روزه`,
      urgency: 'medium',
      daysUntilDue,
      countdownText,
      thresholdDays: s2,
      alreadySent: sentStages.includes('stage2'),
    };
  }

  if (daysUntilDue <= s1) {
    return {
      stageKey: 'stage1',
      stageNumber: 1,
      stageTitle: `مرحله ۱ — اعلام اولیه سررسید (${toPersianDigits(s1)} روزه)`,
      shortLabel: `مرحله ۱ · ${toPersianDigits(s1)} روزه`,
      urgency: 'low',
      daysUntilDue,
      countdownText,
      thresholdDays: s1,
      alreadySent: sentStages.includes('stage1'),
    };
  }

  return null;
}

/**
 * Evaluate all cheques against the 3-stage alert schedule
 */
export function evaluateChequeDueAlerts(
  cheques: ChequeRecord[],
  todayShamsi: string = getCurrentShamsiDate(),
  stageThresholds?: number[]
): {
  allAlerts: EvaluatedChequeAlert[];
  unsentAlerts: EvaluatedChequeAlert[];
  overdueCount: number;
  stage3Count: number;
  stage2Count: number;
  stage1Count: number;
} {
  const allAlerts: EvaluatedChequeAlert[] = [];

  for (const cheque of cheques) {
    const alert = getChequeDueAlertInfo(cheque, todayShamsi, stageThresholds);
    if (alert) {
      allAlerts.push({ cheque, alert });
    }
  }

  // Sort most urgent / soonest due date first
  allAlerts.sort((a, b) => {
    if (a.alert.daysUntilDue !== b.alert.daysUntilDue) {
      return a.alert.daysUntilDue - b.alert.daysUntilDue;
    }
    return b.cheque.amount - a.cheque.amount;
  });

  const unsentAlerts = allAlerts.filter((item) => !item.alert.alreadySent);

  return {
    allAlerts,
    unsentAlerts,
    overdueCount: allAlerts.filter((a) => a.alert.stageKey === 'overdue').length,
    stage3Count: allAlerts.filter((a) => a.alert.stageKey === 'stage3').length,
    stage2Count: allAlerts.filter((a) => a.alert.stageKey === 'stage2').length,
    stage1Count: allAlerts.filter((a) => a.alert.stageKey === 'stage1').length,
  };
}

/**
 * Sort cheques accurately by dueDate (Shamsi numeric), amount, or bankName
 */
export function sortCheques(
  cheques: ChequeRecord[],
  sortBy: ChequeSortField,
  sortDir: ChequeSortDirection = 'asc'
): ChequeRecord[] {
  const factor = sortDir === 'asc' ? 1 : -1;
  return [...cheques].sort((a, b) => {
    let cmp = 0;
    if (sortBy === 'dueDate') {
      cmp = compareShamsiDates(a.dueDate, b.dueDate);
      if (cmp === 0) cmp = (Number(a.amount) || 0) - (Number(b.amount) || 0);
    } else if (sortBy === 'amount') {
      cmp = (Number(a.amount) || 0) - (Number(b.amount) || 0);
      if (cmp === 0) cmp = compareShamsiDates(a.dueDate, b.dueDate);
    } else if (sortBy === 'bank') {
      cmp = (a.bankName || '').localeCompare(b.bankName || '', 'fa');
      if (cmp === 0) cmp = compareShamsiDates(a.dueDate, b.dueDate);
    } else if (sortBy === 'backNumber') {
      const nA = parseInt(normalizeDigitsToEn(a.backNumber || '').replace(/\D/g, ''), 10);
      const nB = parseInt(normalizeDigitsToEn(b.backNumber || '').replace(/\D/g, ''), 10);
      if (!isNaN(nA) && !isNaN(nB)) cmp = nA - nB;
      else cmp = (a.backNumber || '').localeCompare(b.backNumber || '', 'fa');
    } else if (sortBy === 'chequeNumber') {
      const nA = parseInt(normalizeDigitsToEn(a.chequeNumber || '').replace(/\D/g, ''), 10);
      const nB = parseInt(normalizeDigitsToEn(b.chequeNumber || '').replace(/\D/g, ''), 10);
      if (!isNaN(nA) && !isNaN(nB)) cmp = nA - nB;
      else cmp = (a.chequeNumber || '').localeCompare(b.chequeNumber || '', 'fa');
    }
    return cmp * factor;
  });
}

/**
 * Compress an uploaded cheque photo / scan client-side so it fits comfortably in localStorage & backups
 */
export async function compressChequeImageFile(
  file: File,
  maxWidth = 1200,
  quality = 0.78
): Promise<{ dataUrl: string; fileName: string; sizeKb: number }> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('لطفاً یک فایل تصویری معتبر (JPG, PNG, WEBP) انتخاب کنید.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر چک.'));
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('تصویر انتخاب‌شده قابل پردازش نیست.'));
      img.onload = () => {
        try {
          const scale = img.width > maxWidth ? maxWidth / img.width : 1;
          const targetW = Math.max(1, Math.round(img.width * scale));
          const targetH = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({
              dataUrl: rawDataUrl,
              fileName: file.name,
              sizeKb: Math.round((rawDataUrl.length * 0.75) / 1024),
            });
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          let compressed = canvas.toDataURL('image/jpeg', quality);
          // Second pass if still heavy (> 280 KB)
          if (compressed.length > 380000) {
            compressed = canvas.toDataURL('image/jpeg', 0.62);
          }

          resolve({
            dataUrl: compressed,
            fileName: file.name,
            sizeKb: Math.max(1, Math.round((compressed.length * 0.75) / 1024)),
          });
        } catch {
          resolve({
            dataUrl: rawDataUrl,
            fileName: file.name,
            sizeKb: Math.round((rawDataUrl.length * 0.75) / 1024),
          });
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}
