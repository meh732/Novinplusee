import { getApiUrl } from './apiConfig';
import { getAuthHeaders } from './authSessionStore';

export type WeavingTransactionType = 'yarn_out' | 'fabric_in' | 'yarn_return';

export interface WeaverProfile {
  id: string;
  code: string;
  name: string;
  workshopName?: string;
  phone?: string;
  defaultWastePercent: number;
  notes?: string;
  isActive: boolean;
  createdAt: string;
}

export interface WeavingTransaction {
  id: string;
  receiptNumber: number;
  type: WeavingTransactionType;
  date: string; // Shamsi YYYY/MM/DD
  weaverId: string;
  weaverName: string;
  yarnType: string;
  yarnWeightKg: number; // Used for yarn_out (+) and yarn_return (-)
  fabricType?: string;
  rollsCount?: number; // تعداد طاقه تحویلی
  fabricWeightKg?: number; // وزن خالص پارچه تحویلی (کیلوگرم)
  wastePercent?: number; // درصد ضایعات تعیین‌شده توسط مدیر
  wasteWeightKg?: number; // وزن ضایعات محاسبه‌شده (کیلوگرم)
  consumedYarnKg?: number; // وزن پارچه + ضایعات = مقدار کل نخ کسرشده از مانده بافنده
  purchaseInvoiceRef?: string; // مرجع اختیاری فاکتور خرید نخ (بدون اثر مالی)
  notes?: string;
  createdAt: string;
}

export interface WeavingStoreData {
  weavers: WeaverProfile[];
  transactions: WeavingTransaction[];
  updatedAt: string;
}

export interface WeaverBalanceSummary {
  weaver: WeaverProfile;
  yarnOutKg: number;
  rollsIn: number;
  fabricInKg: number;
  wasteKg: number;
  consumedYarnKg: number;
  yarnReturnKg: number;
  remainingYarnKg: number;
  effectiveWastePercent: number;
  txCount: number;
  lastTxDate: string | null;
}

export interface YarnTypeBalanceSummary {
  yarnType: string;
  yarnOutKg: number;
  fabricInKg: number;
  wasteKg: number;
  consumedYarnKg: number;
  yarnReturnKg: number;
  remainingYarnKg: number;
}

const WEAVING_STORAGE_KEY = 'meh_weaving_mgmt_v1';

export function roundWeightKg(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 1000) / 1000;
}

/**
 * Standard textile waste calculation:
 * wasteWeightKg = fabricWeightKg * (wastePercent / 100)
 * consumedYarnKg = fabricWeightKg + wasteWeightKg
 */
export function calculateFabricYarnConsumption(
  fabricWeightKg: number,
  wastePercent: number
): { wasteWeightKg: number; consumedYarnKg: number } {
  const safeFabric = Math.max(0, Number(fabricWeightKg) || 0);
  const safePct = Math.max(0, Math.min(100, Number(wastePercent) || 0));
  const wasteWeightKg = roundWeightKg((safeFabric * safePct) / 100);
  const consumedYarnKg = roundWeightKg(safeFabric + wasteWeightKg);
  return { wasteWeightKg, consumedYarnKg };
}

export function computeWeaverBalances(
  weavers: WeaverProfile[],
  transactions: WeavingTransaction[]
): WeaverBalanceSummary[] {
  const map = new Map<string, WeaverBalanceSummary>();

  weavers.forEach((w) => {
    map.set(w.id, {
      weaver: w,
      yarnOutKg: 0,
      rollsIn: 0,
      fabricInKg: 0,
      wasteKg: 0,
      consumedYarnKg: 0,
      yarnReturnKg: 0,
      remainingYarnKg: 0,
      effectiveWastePercent: 0,
      txCount: 0,
      lastTxDate: null,
    });
  });

  for (const tx of transactions) {
    let row = map.get(tx.weaverId);
    if (!row) {
      row = {
        weaver: {
          id: tx.weaverId,
          code: 'WV-??',
          name: tx.weaverName || 'بافنده حذف‌شده',
          defaultWastePercent: 0,
          isActive: false,
          createdAt: tx.date,
        },
        yarnOutKg: 0,
        rollsIn: 0,
        fabricInKg: 0,
        wasteKg: 0,
        consumedYarnKg: 0,
        yarnReturnKg: 0,
        remainingYarnKg: 0,
        effectiveWastePercent: 0,
        txCount: 0,
        lastTxDate: null,
      };
      map.set(tx.weaverId, row);
    }

    row.txCount += 1;
    if (!row.lastTxDate || tx.date > row.lastTxDate) {
      row.lastTxDate = tx.date;
    }

    if (tx.type === 'yarn_out') {
      row.yarnOutKg = roundWeightKg(row.yarnOutKg + (Number(tx.yarnWeightKg) || 0));
    } else if (tx.type === 'fabric_in') {
      const fKg = Number(tx.fabricWeightKg) || 0;
      const wKg =
        typeof tx.wasteWeightKg === 'number'
          ? tx.wasteWeightKg
          : calculateFabricYarnConsumption(fKg, Number(tx.wastePercent) || 0).wasteWeightKg;
      const cKg =
        typeof tx.consumedYarnKg === 'number' ? tx.consumedYarnKg : roundWeightKg(fKg + wKg);

      row.rollsIn += Number(tx.rollsCount) || 0;
      row.fabricInKg = roundWeightKg(row.fabricInKg + fKg);
      row.wasteKg = roundWeightKg(row.wasteKg + wKg);
      row.consumedYarnKg = roundWeightKg(row.consumedYarnKg + cKg);
    } else if (tx.type === 'yarn_return') {
      row.yarnReturnKg = roundWeightKg(row.yarnReturnKg + (Number(tx.yarnWeightKg) || 0));
    }
  }

  return Array.from(map.values()).map((row) => {
    const remainingYarnKg = roundWeightKg(row.yarnOutKg - row.consumedYarnKg - row.yarnReturnKg);
    const effectiveWastePercent =
      row.fabricInKg > 0 ? Math.round((row.wasteKg / row.fabricInKg) * 10000) / 100 : 0;
    return {
      ...row,
      remainingYarnKg,
      effectiveWastePercent,
    };
  });
}

export function computeYarnTypeBalances(
  transactions: WeavingTransaction[]
): YarnTypeBalanceSummary[] {
  const map = new Map<string, YarnTypeBalanceSummary>();

  for (const tx of transactions) {
    const key = (tx.yarnType || 'نخ عمومی').trim() || 'نخ عمومی';
    let row = map.get(key);
    if (!row) {
      row = {
        yarnType: key,
        yarnOutKg: 0,
        fabricInKg: 0,
        wasteKg: 0,
        consumedYarnKg: 0,
        yarnReturnKg: 0,
        remainingYarnKg: 0,
      };
      map.set(key, row);
    }
    if (tx.type === 'yarn_out') {
      row.yarnOutKg = roundWeightKg(row.yarnOutKg + (Number(tx.yarnWeightKg) || 0));
    } else if (tx.type === 'fabric_in') {
      const fKg = Number(tx.fabricWeightKg) || 0;
      const wKg =
        typeof tx.wasteWeightKg === 'number'
          ? tx.wasteWeightKg
          : calculateFabricYarnConsumption(fKg, Number(tx.wastePercent) || 0).wasteWeightKg;
      const cKg =
        typeof tx.consumedYarnKg === 'number' ? tx.consumedYarnKg : roundWeightKg(fKg + wKg);
      row.fabricInKg = roundWeightKg(row.fabricInKg + fKg);
      row.wasteKg = roundWeightKg(row.wasteKg + wKg);
      row.consumedYarnKg = roundWeightKg(row.consumedYarnKg + cKg);
    } else if (tx.type === 'yarn_return') {
      row.yarnReturnKg = roundWeightKg(row.yarnReturnKg + (Number(tx.yarnWeightKg) || 0));
    }
  }

  return Array.from(map.values())
    .map((r) => ({
      ...r,
      remainingYarnKg: roundWeightKg(r.yarnOutKg - r.consumedYarnKg - r.yarnReturnKg),
    }))
    .sort((a, b) => b.remainingYarnKg - a.remainingYarnKg);
}

export function loadLocalWeavingStore(): WeavingStoreData {
  try {
    const raw = localStorage.getItem(WEAVING_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          weavers: Array.isArray(parsed.weavers) ? parsed.weavers : [],
          transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        };
      }
    }
  } catch {}
  return { weavers: [], transactions: [], updatedAt: new Date().toISOString() };
}

export function saveLocalWeavingStore(data: WeavingStoreData): void {
  try {
    localStorage.setItem(WEAVING_STORAGE_KEY, JSON.stringify(data));
  } catch {}
}

export async function fetchServerWeavingStore(): Promise<WeavingStoreData | null> {
  try {
    const res = await fetch(getApiUrl('/api/weaving'), {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.ok && json.data) {
      const normalized: WeavingStoreData = {
        weavers: Array.isArray(json.data.weavers) ? json.data.weavers : [],
        transactions: Array.isArray(json.data.transactions) ? json.data.transactions : [],
        updatedAt: typeof json.data.updatedAt === 'string' ? json.data.updatedAt : new Date().toISOString(),
      };
      saveLocalWeavingStore(normalized);
      return normalized;
    }
  } catch {
    // offline fallback to local cache
  }
  return null;
}

export async function persistWeavingStore(data: WeavingStoreData): Promise<boolean> {
  saveLocalWeavingStore(data);
  try {
    const res = await fetch(getApiUrl('/api/weaving'), {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(data),
    });
    return res.ok;
  } catch {
    return false;
  }
}
