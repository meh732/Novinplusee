import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { FabricCoreType, FabricLabel, LabelTemplateSettings, Warehouse } from '../types/accounting';

const PRODUCT_SLUG_MAP: Record<string, string> = {
  'غواصی': 'GHAVASI',
  'مازراتی': 'MAZRATI',
  'کرپ': 'KEREP',
  'ملانژ': 'MELANJ',
  'یکرو': '1RO',
  'یک رو': '1RO',
  'دورو': '2RO',
  'دورویه': '2RO',
  'دورس': 'DORS',
  'پنبه': 'PANBE',
  'پلی استر': 'POLY',
  'پلی‌استر': 'POLY',
  'اسپان': 'SPAN',
  'ویسکوز': 'VISCOSE',
  'لنین': 'LENIN',
  'لینن': 'LENIN',
  'مخمل': 'MAKHMAL',
  'جین': 'JEAN',
  'کشی': 'KESHI',
  'ریون': 'REYON',
  'تریکو': 'TRIKO',
  'ساتن': 'SATEN',
  'حریر': 'HARIR',
  'گاباردین': 'GABARDN',
  'کتان': 'KATAN',
  'فلامنت': 'FILAMNT',
  'بنگالین': 'BANGALN',
  'پشمی': 'PASHMI',
  'کشباف': 'KESHBAF',
  'فانریپ': 'FANRIP',
  'جودون': 'JODON',
  'تترون': 'TETRON',
  'پوپلیین': 'POPLIN',
  'پوپلین': 'POPLIN',
  'ابریشم': 'ABRISFM',
  'آستر': 'ASTAR',
  'استر': 'ASTAR',
  'لایی': 'LAYI',
  'فوتر': 'FOTER',
  'بافت': 'BAFT',
  'نخ': 'YARN',
  'پارچه': 'FAB',
};

const COLOR_CODE_MAP: Record<string, string> = {
  'سفید': 'WHT',
  'مشکی': 'BLK',
  'سیاه': 'BLK',
  'سرمه‌ای': 'NVY',
  'سرمه ای': 'NVY',
  'سرمائی': 'NVY',
  'طوسی روشن': 'LGRY',
  'طوسی تیره': 'DGRY',
  'طوسی': 'GRY',
  'خاکستری': 'GRY',
  'ذغالی': 'CHR',
  'زغالی': 'CHR',
  'کرم': 'CRM',
  'بژ': 'BGE',
  'شتری': 'CML',
  'زرشکی': 'BRG',
  'قرمز': 'RED',
  'سبز یشمی': 'YSH',
  'یشمی': 'YSH',
  'سبز': 'GRN',
  'آبی کاربنی': 'KBN',
  'کاربنی': 'KBN',
  'آبی': 'BLU',
  'بنفش': 'PRP',
  'بادمجانی': 'EGP',
  'صورتی چرک': 'DPK',
  'صورتی': 'PNK',
  'قهوه‌ای': 'BRN',
  'قهوه ای': 'BRN',
  'زرد': 'YLW',
  'نارنجی': 'ORG',
  'خردلی': 'MST',
  'فیروزه‌ای': 'TRQ',
  'فیروزه ای': 'TRQ',
  'طلایی': 'GLD',
  'نقره‌ای': 'SLV',
  'نقره ای': 'SLV',
  'یاسی': 'LAV',
  'زیتونی': 'OLV',
  'کالباسی': 'KLP',
  'شیری': 'SHR',
  'نباتی': 'NBT',
  'خام': 'RAW',
  'چریکی': 'CMO',
  'آسمانی': 'SKY',
  'گلبهی': 'GLB',
  'نسکافه‌ای': 'NSK',
  'نسکافه ای': 'NSK',
  'عنابی': 'ANB',
};

const PERSIAN_CHAR_MAP: Record<string, string> = {
  ا: 'A', آ: 'A', أ: 'A', إ: 'A', ب: 'B', پ: 'P', ت: 'T', ط: 'T', ث: 'S', ص: 'S', س: 'S',
  ج: 'J', چ: 'CH', ح: 'H', ه: 'H', خ: 'KH', د: 'D', ذ: 'Z', ز: 'Z', ض: 'Z', ظ: 'Z',
  ر: 'R', ژ: 'ZH', ش: 'SH', ع: 'A', غ: 'GH', ف: 'F', ق: 'GH', ک: 'K', ك: 'K', گ: 'G',
  ل: 'L', م: 'M', ن: 'N', و: 'V', ی: 'I', ي: 'I', ى: 'I', ء: '', ؤ: 'O', ئ: 'E',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

function transliterateToAsciiCode(raw: string, maxLen: number): string {
  const cleaned = (raw || '').replace(/[\u200c\u200f\u200e]+/g, ' ').trim();
  if (!cleaned) return '';
  let out = '';
  for (const ch of cleaned) {
    if (/[A-Za-z0-9]/.test(ch)) {
      out += ch.toUpperCase();
    } else if (PERSIAN_CHAR_MAP[ch] !== undefined) {
      out += PERSIAN_CHAR_MAP[ch];
    }
    if (out.length >= maxLen) break;
  }
  return out.slice(0, maxLen).toUpperCase();
}

export function getProductBarcodeSlug(productTitle?: string, productCode?: string): string {
  const normalizedTitle = (productTitle || '').replace(/[\u200c]+/g, ' ').trim();
  if (normalizedTitle) {
    // Check full or word-level matches in dictionary (e.g. "غواصی سوپر" -> "GHAVASI")
    for (const [fa, en] of Object.entries(PRODUCT_SLUG_MAP)) {
      if (normalizedTitle === fa || normalizedTitle.startsWith(`${fa} `)) {
        return en;
      }
    }
    for (const [fa, en] of Object.entries(PRODUCT_SLUG_MAP)) {
      if (fa.length >= 3 && normalizedTitle.includes(fa)) {
        return en;
      }
    }
    const firstWord = normalizedTitle.split(/\s+/)[0];
    const translit = transliterateToAsciiCode(firstWord, 7);
    if (translit.length >= 2) return translit;
  }
  const codeSlug = (productCode || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();
  return codeSlug || 'FAB';
}

export function getColorBarcodeSlug(colorName?: string): string {
  const normalizedColor = (colorName || '').replace(/[\u200c]+/g, ' ').trim();
  if (!normalizedColor) return 'STD';
  if (COLOR_CODE_MAP[normalizedColor]) return COLOR_CODE_MAP[normalizedColor];
  for (const [fa, en] of Object.entries(COLOR_CODE_MAP)) {
    if (normalizedColor.includes(fa)) return en;
  }
  const translit = transliterateToAsciiCode(normalizedColor.split(/\s+/)[0], 4);
  return translit || 'CLR';
}

export function formatWeightForBarcode(weightKg?: number): string {
  const n = Number(weightKg) || 0;
  if (n <= 0) return '0K';
  const rounded = Math.round(n * 100) / 100;
  const formatted = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(2).replace(/0$/, '');
  return `${formatted}K`;
}

/**
 * Generates a unique, human-readable, barcode-safe structured code for a fabric roll/compact:
 *   {PRODUCT_SLUG}-{COLOR_SLUG}-{NET_WEIGHT}K-{SEQ}
 * Example: GHAVASI-BLK-24.5K-01
 */
export function generateStructuredFabricCode(params: {
  productTitle?: string;
  productCode?: string;
  colorName?: string;
  weightKg?: number;
  seq?: number;
}): string {
  const prod = getProductBarcodeSlug(params.productTitle, params.productCode);
  const color = getColorBarcodeSlug(params.colorName);
  const weight = formatWeightForBarcode(params.weightKg);
  const seqStr = String(Math.max(1, params.seq || 1)).padStart(2, '0');
  return `${prod}-${color}-${weight}-${seqStr}`;
}

export const CORE_TYPE_OPTIONS: { id: FabricCoreType; label: string; defaultKg: number }[] = [
  { id: 'wood', label: 'چوب داخل طاقه', defaultKg: 1.0 },
  { id: 'cardboard', label: 'لوله مقوایی / کاغذی', defaultKg: 0.6 },
  { id: 'plastic', label: 'لوله پلاستیکی / بوبین', defaultKg: 0.4 },
  { id: 'none', label: 'بدون مغزی', defaultKg: 0 },
];

export const CORE_TYPE_LABELS: Record<FabricCoreType, string> = {
  wood: 'چوب',
  cardboard: 'مقوا/کاغذ',
  plastic: 'پلاستیک',
  none: 'بدون مغزی',
};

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

export function generateBarcode128DataUrl(text: string): string {
  try {
    if (typeof document === 'undefined' || !text) return '';
    const canvas = document.createElement('canvas');
    JsBarcode(canvas, text, {
      format: 'CODE128',
      displayValue: false,
      margin: 2,
      height: 44,
      width: 1.65,
      lineColor: '#0f172a',
      background: '#ffffff',
    });
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

/**
 * Generates or returns the human-readable reference code displayed directly under
 * every barcode/QR and indexed across Cardex & traceability.
 * Structured labels use {PRODUCT}-{COLOR}-{WEIGHT}K-{SEQ} (e.g. GHAVASI-BLK-24.5K-01).
 */
export function getLabelReferenceCode(
  lbl: Pick<FabricLabel, 'id' | 'qrCode' | 'referenceCode' | 'receiptNumber' | 'productCode'>
): string {
  if (lbl.referenceCode && lbl.referenceCode.trim()) return lbl.referenceCode.trim().toUpperCase();
  if (lbl.qrCode && /^[A-Z0-9]+-[A-Z0-9]+-[0-9]+(?:\.[0-9]+)?K-\d+$/i.test(lbl.qrCode.trim())) {
    return lbl.qrCode.trim().toUpperCase();
  }
  const base = `${lbl.qrCode || ''}|${lbl.id || ''}`;
  let hash = 2166136261;
  for (let i = 0; i < base.length; i++) {
    hash ^= base.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const code4 = ((hash >>> 0) % 46656).toString(36).toUpperCase().padStart(3, '0');
  const receiptPart = lbl.receiptNumber ? `R${lbl.receiptNumber}` : (lbl.productCode || '').replace(/[^A-Za-z0-9]/g, '').slice(-3).toUpperCase() || 'LBL';
  return `RF-${receiptPart}-${code4}`;
}

export const LABEL_SIZE_PRESETS: { id: string; label: string; widthMm: number; heightMm: number }[] = [
  { id: '50x30', label: '۵۰×۳۰ mm (کوچک حرارتی)', widthMm: 50, heightMm: 30 },
  { id: '60x40', label: '۶۰×۴۰ mm (حرارتی رایج)', widthMm: 60, heightMm: 40 },
  { id: '70x50', label: '۷۰×۵۰ mm (متوسط)', widthMm: 70, heightMm: 50 },
  { id: '80x50', label: '۸۰×۵۰ mm (استاندارد طاقه)', widthMm: 80, heightMm: 50 },
  { id: '100x60', label: '۱۰۰×۶۰ mm (بزرگ انبار)', widthMm: 100, heightMm: 60 },
  { id: '100x80', label: '۱۰۰×۸۰ mm (کامل با بارکد دوگانه)', widthMm: 100, heightMm: 80 },
  { id: '100x100', label: '۱۰۰×۱۰۰ mm (مربعی طاقه/کارتن)', widthMm: 100, heightMm: 100 },
];

export const DEFAULT_LABEL_TEMPLATE: LabelTemplateSettings = {
  presetId: '80x50',
  widthMm: 80,
  heightMm: 50,
  barcodeMode: 'both',
  layoutStyle: 'classic',
  fontScale: 'md',
  showCompanyName: true,
  showProductTitle: true,
  showProductCode: true,
  showPackageType: true,
  showWeightKg: true,
  showColor: true,
  showLotNumber: true,
  showWarehouse: true,
  showReceiptNumber: true,
  showEntryDate: true,
  showSupplier: false,
  showReferenceCode: true,
  showNotes: false,
};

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
