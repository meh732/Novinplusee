import type { FabricPackageType, Product, ProductKind } from '../types/accounting';

export const FABRIC_SECONDARY_UNITS = ['طاقه', 'کامپکت'] as const;
export type FabricSecondaryUnit = (typeof FABRIC_SECONDARY_UNITS)[number];

export const YARN_PRIMARY_UNIT = 'کیلوگرم' as const;
export const YARN_SECONDARY_UNIT = 'کارتن' as const;

export const GENERAL_SELECTABLE_UNITS = [
  'کیلوگرم',
  'عدد',
  'متر',
  'طاقه',
  'کامپکت',
  'کارتن',
  'بسته',
  'رول',
  'جفت',
  'لیتر',
  'ست',
] as const;

export const GENERAL_SECONDARY_UNITS = [
  '',
  'طاقه',
  'کامپکت',
  'کارتن',
  'بسته',
  'عدد',
  'رول',
] as const;

/**
 * Infers the product kind (fabric | yarn | other) cleanly for both newly created
 * and legacy products so backward compatibility is 100% preserved.
 */
export function getProductKind(product?: Partial<Product> | null): ProductKind {
  if (!product) return 'fabric';
  if (product.productKind === 'fabric' || product.productKind === 'yarn' || product.productKind === 'other') {
    return product.productKind;
  }
  const haystack = `${product.title || ''} ${product.categoryTitle || ''} ${product.secondaryUnit || ''}`.toLowerCase();
  if (
    product.secondaryUnit === 'کارتن' ||
    haystack.includes('نخ') ||
    haystack.includes('yarn')
  ) {
    return 'yarn';
  }
  if (
    product.secondaryUnit === 'طاقه' ||
    product.secondaryUnit === 'کامپکت' ||
    product.unit === 'کیلوگرم' ||
    haystack.includes('پارچه') ||
    haystack.includes('طاقه') ||
    haystack.includes('کامپکت')
  ) {
    return 'fabric';
  }
  return 'other';
}

export function isYarnProduct(product?: Partial<Product> | null): boolean {
  return getProductKind(product) === 'yarn';
}

export function isFabricProduct(product?: Partial<Product> | null): boolean {
  return getProductKind(product) === 'fabric';
}

export function getProductSecondaryUnit(product?: Partial<Product> | null): string {
  if (!product) return 'طاقه';
  if (product.secondaryUnit) return product.secondaryUnit;
  const kind = getProductKind(product);
  if (kind === 'yarn') return YARN_SECONDARY_UNIT;
  if (kind === 'fabric') return 'طاقه';
  return '';
}

export function getDefaultFabricPackageType(product?: Partial<Product> | null): FabricPackageType {
  const sec = getProductSecondaryUnit(product);
  return sec === 'کامپکت' ? 'compact' : 'roll';
}

export function getProductDisplayUnit(product?: Partial<Product> | null): string {
  if (!product) return 'کیلوگرم / طاقه';
  const primary = product.unit || 'کیلوگرم';
  const secondary = getProductSecondaryUnit(product);
  if (secondary && secondary !== primary) {
    return `${primary} / ${secondary}`;
  }
  return primary;
}

export function getProductKindLabel(kind: ProductKind): string {
  if (kind === 'fabric') return 'پارچه';
  if (kind === 'yarn') return 'نخ';
  return 'سایر کالاها';
}
