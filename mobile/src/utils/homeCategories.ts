import { ProductCategory } from '@/types/product';

export const APPROVED_HOME_CATEGORY_NAMES = [
  'Traditional Clothing',
  'Handwoven Textiles',
  'Jewelry',
  'Pottery & Ceramics',
  'Baskets & Weaving',
  'Leather Crafts',
  'Paintings & Artwork',
  'Home Decorations',
] as const;

export function normalizeCategoryName(name: string | null | undefined): string {
  if (typeof name !== 'string') {
    return '';
  }
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

const APPROVED_CATEGORY_ORDER = new Map<string, number>(
  APPROVED_HOME_CATEGORY_NAMES.map((name, index) => [
    normalizeCategoryName(name),
    index,
  ])
);

/**
 * Filters backend categories to the approved customer-facing set for the Home
 * screen horizontal category strip. Preserves backend IDs and metadata without
 * mutating the input array or affecting Explore, Artisan, or Admin views.
 */
export function filterApprovedHomeCategories(
  categories: readonly ProductCategory[]
): ProductCategory[] {
  const seenNormalizedNames = new Set<string>();
  const approved: ProductCategory[] = [];

  for (const category of categories) {
    if (!category || typeof category.id !== 'string' || !category.id.trim()) {
      continue;
    }
    if (category.is_active === false) {
      continue;
    }

    const normalizedName = normalizeCategoryName(category.name);
    if (!APPROVED_CATEGORY_ORDER.has(normalizedName)) {
      continue;
    }
    if (seenNormalizedNames.has(normalizedName)) {
      continue;
    }

    seenNormalizedNames.add(normalizedName);
    approved.push({
      ...category,
      name: category.name.trim().replace(/\s+/g, ' '),
    });
  }

  return approved.sort((a, b) => {
    const orderA =
      APPROVED_CATEGORY_ORDER.get(normalizeCategoryName(a.name)) ??
      Number.MAX_SAFE_INTEGER;
    const orderB =
      APPROVED_CATEGORY_ORDER.get(normalizeCategoryName(b.name)) ??
      Number.MAX_SAFE_INTEGER;
    return orderA - orderB;
  });
}
