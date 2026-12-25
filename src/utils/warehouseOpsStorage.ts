import type { ConsumedBarcodeRecord, WarehouseReceipt, WarehouseTransfer } from '../types/accounting';
import { getApiUrl } from './apiConfig';
import { getAuthHeaders, getInMemoryAuthToken } from './authSessionStore';

const WAREHOUSE_OPS_STORAGE_KEY = 'meh_warehouse_ops_v1';

export interface WarehouseOpsStore {
  receipts: WarehouseReceipt[];
  transfers: WarehouseTransfer[];
  consumedBarcodes?: ConsumedBarcodeRecord[];
  replaceConsumedBarcodes?: boolean;
  updatedAt: string;
}

export function loadLocalWarehouseOps(): WarehouseOpsStore {
  try {
    const raw = localStorage.getItem(WAREHOUSE_OPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          receipts: Array.isArray(parsed.receipts) ? parsed.receipts : [],
          transfers: Array.isArray(parsed.transfers) ? parsed.transfers : [],
          consumedBarcodes: Array.isArray(parsed.consumedBarcodes) ? parsed.consumedBarcodes : [],
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        };
      }
    }
  } catch (err) {
    console.warn('Error loading local warehouse ops store:', err);
  }
  return {
    receipts: [],
    transfers: [],
    updatedAt: new Date().toISOString(),
  };
}

export function saveLocalWarehouseOps(store: WarehouseOpsStore): void {
  try {
    localStorage.setItem(WAREHOUSE_OPS_STORAGE_KEY, JSON.stringify(store));
  } catch (err) {
    console.warn('Error saving local warehouse ops store:', err);
  }
}

export async function fetchServerWarehouseOps(): Promise<WarehouseOpsStore | null> {
  try {
    if (!getInMemoryAuthToken()) return null;
    const res = await fetch(getApiUrl('/api/warehouse-ops'), {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.ok && json?.data) {
      return {
        receipts: Array.isArray(json.data.receipts) ? json.data.receipts : [],
        transfers: Array.isArray(json.data.transfers) ? json.data.transfers : [],
        consumedBarcodes: Array.isArray(json.data.consumedBarcodes) ? json.data.consumedBarcodes : [],
        updatedAt: typeof json.data.updatedAt === 'string' ? json.data.updatedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function pushServerWarehouseOps(store: WarehouseOpsStore): Promise<boolean> {
  try {
    if (!getInMemoryAuthToken()) return false;
    const res = await fetch(getApiUrl('/api/warehouse-ops'), {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(store),
    });
    return res.ok;
  } catch {
    return false;
  }
}
