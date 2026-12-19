import QRCode from 'qrcode';
import { FabricLabel, Warehouse } from '../types/accounting';

export interface WarehouseTreeNode {
  warehouse: Warehouse;
  depth: number;
  fullPath: string;
  children: WarehouseTreeNode[];
  directLabelsCount: number;
  directWeightKg: number;
  totalLabelsCount: number; // recursive including all sub-warehouses
  totalWeightKg: number; // recursive including all sub-warehouses
}

export function getWarehouseFullPath(warehouseId: string, warehouses: Warehouse[]): string {
  const map = new Map<string, Warehouse>();
  warehouses.forEach((w) => map.set(w.id, w));

  const visited = new Set<string>();
  const parts: string[] = [];
  let currId: string | null | undefined = warehouseId;

  while (currId && !visited.has(currId)) {
    visited.add(currId);
    const w = map.get(currId);
    if (!w) break;
    parts.unshift(w.name);
    currId = w.parentId;
  }

  return parts.join(' ← ');
}

export function getDescendantWarehouseIds(rootId: string, warehouses: Warehouse[]): string[] {
  const result = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const w of warehouses) {
      if (w.parentId && result.has(w.parentId) && !result.has(w.id)) {
        result.add(w.id);
        added = true;
      }
    }
  }
  return Array.from(result);
}

export function wouldCreateWarehouseCycle(
  warehouseId: string,
  candidateParentId: string | null | undefined,
  warehouses: Warehouse[]
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === warehouseId) return true;
  const descendants = getDescendantWarehouseIds(warehouseId, warehouses);
  return descendants.includes(candidateParentId);
}

export function buildWarehouseTree(
  warehouses: Warehouse[],
  fabricLabels: FabricLabel[]
): WarehouseTreeNode[] {
  const inStockLabels = fabricLabels.filter(
    (l) => l.status === 'in_stock' || l.status === 'reserved'
  );
  const labelMap = new Map<string, { count: number; weight: number }>();

  for (const lbl of inStockLabels) {
    const prev = labelMap.get(lbl.warehouseId) || { count: 0, weight: 0 };
    labelMap.set(lbl.warehouseId, {
      count: prev.count + 1,
      weight: prev.weight + (Number(lbl.weightKg) || 0),
    });
  }

  const byParent = new Map<string, Warehouse[]>();
  const idSet = new Set(warehouses.map((w) => w.id));

  for (const w of warehouses) {
    const pKey = w.parentId && idSet.has(w.parentId) ? w.parentId : '__ROOT__';
    const arr = byParent.get(pKey) || [];
    arr.push(w);
    byParent.set(pKey, arr);
  }

  const buildNode = (w: Warehouse, depth: number, visited: Set<string>): WarehouseTreeNode => {
    const nextVisited = new Set(visited);
    nextVisited.add(w.id);

    const direct = labelMap.get(w.id) || { count: 0, weight: 0 };
    const rawChildren = (byParent.get(w.id) || []).filter((ch) => !nextVisited.has(ch.id));
    const children = rawChildren.map((ch) => buildNode(ch, depth + 1, nextVisited));

    const childCount = children.reduce((s, c) => s + c.totalLabelsCount, 0);
    const childWeight = children.reduce((s, c) => s + c.totalWeightKg, 0);

    return {
      warehouse: w,
      depth,
      fullPath: getWarehouseFullPath(w.id, warehouses),
      children,
      directLabelsCount: direct.count,
      directWeightKg: Number(direct.weight.toFixed(2)),
      totalLabelsCount: direct.count + childCount,
      totalWeightKg: Number((direct.weight + childWeight).toFixed(2)),
    };
  };

  const roots = byParent.get('__ROOT__') || [];
  return roots.map((r) => buildNode(r, 0, new Set<string>()));
}

export function flattenWarehouseTree(nodes: WarehouseTreeNode[]): WarehouseTreeNode[] {
  const out: WarehouseTreeNode[] = [];
  const walk = (list: WarehouseTreeNode[]) => {
    for (const n of list) {
      out.push(n);
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

export function generateFabricQrCode(productCode?: string, seq?: number): string {
  const prefix = 'FAB';
  const prodPart = (productCode || 'TX').replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'TX';
  const tsPart = Date.now().toString(36).toUpperCase().slice(-5);
  const randPart = Math.random().toString(36).substring(2, 5).toUpperCase();
  const seqPart = seq !== undefined ? String(seq).padStart(2, '0') : '';
  return `${prefix}-${prodPart}-${tsPart}${seqPart}${randPart}`;
}

export async function generateQrDataUrl(text: string, width = 180): Promise<string> {
  try {
    return await QRCode.toDataURL(text, {
      width,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });
  } catch {
    return '';
  }
}

export const COMMON_FABRIC_COLORS: { name: string; hex: string }[] = [
  { name: 'سفید', hex: '#f8fafc' },
  { name: 'مشکی', hex: '#0f172a' },
  { name: 'سرمه‌ای', hex: '#1e3a8a' },
  { name: 'طوسی روشن', hex: '#cbd5e1' },
  { name: 'ذغالی', hex: '#334155' },
  { name: 'کرم', hex: '#fef3c7' },
  { name: 'بژ / شتری', hex: '#d97706' },
  { name: 'زرشکی', hex: '#991b1b' },
  { name: 'قرمز', hex: '#dc2626' },
  { name: 'سبز یشمی', hex: '#065f46' },
  { name: 'آبی کاربنی', hex: '#1d4ed8' },
  { name: 'بنفش / بادمجانی', hex: '#6b21a8' },
  { name: 'صورتی چرک', hex: '#db2777' },
  { name: 'قهوه‌ای', hex: '#78350f' },
];
