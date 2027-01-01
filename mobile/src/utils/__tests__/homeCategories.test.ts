/// <reference types="jest" />

import { ProductCategory } from '@/types/product';
import {
  APPROVED_HOME_CATEGORY_NAMES,
  filterApprovedHomeCategories,
  normalizeCategoryName,
} from '@/utils/homeCategories';

function makeCategory(
  id: string,
  name: string,
  overrides: Partial<ProductCategory> = {}
): ProductCategory {
  return {
    id,
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name,
    description: null,
    icon_name: 'pricetag-outline',
    display_order: 0,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('homeCategories', () => {
  it('normalizes category names safely', () => {
    expect(normalizeCategoryName('  Pottery   &  Ceramics ')).toBe('pottery & ceramics');
    expect(normalizeCategoryName('')).toBe('');
    expect(normalizeCategoryName(null)).toBe('');
    expect(normalizeCategoryName(undefined)).toBe('');
  });

  it('keeps only approved customer-facing categories in canonical order', () => {
    const input: ProductCategory[] = [
      makeCategory('cat-home', 'Home Decorations'),
      makeCategory('cat-pub', 'Public Cat'),
      makeCategory('cat-cust', 'Cust Orders Active Cat'),
      makeCategory('cat-mig19', 'Mig019 Cat'),
      makeCategory('cat-mig20', 'Mig020 Cat'),
      makeCategory('cat-cart', 'Cart Active Cat'),
      makeCategory('cat-pay', 'Payment Test Cat'),
      makeCategory('cat-fulfill', 'Artisan Fulfillment Cat'),
      makeCategory('cat-jewelry', 'Jewelry'),
      makeCategory('cat-clothing', 'Traditional Clothing'),
      makeCategory('cat-leather', 'Leather Crafts'),
      makeCategory('cat-textiles', 'Handwoven Textiles'),
      makeCategory('cat-pottery', 'Pottery & Ceramics'),
      makeCategory('cat-paint', 'Paintings & Artwork'),
      makeCategory('cat-basket', 'Baskets & Weaving'),
    ];

    const result = filterApprovedHomeCategories(input);

    expect(result.map((c) => c.name)).toEqual([...APPROVED_HOME_CATEGORY_NAMES]);
    expect(result.map((c) => c.id)).toEqual([
      'cat-clothing',
      'cat-textiles',
      'cat-jewelry',
      'cat-pottery',
      'cat-basket',
      'cat-leather',
      'cat-paint',
      'cat-home',
    ]);
  });

  it('deduplicates categories with different casing or spacing and trims names', () => {
    const input: ProductCategory[] = [
      makeCategory('cat-1', '  jewelry  '),
      makeCategory('cat-2', 'JEWELRY'),
      makeCategory('cat-3', 'Pottery   &  Ceramics'),
    ];

    const result = filterApprovedHomeCategories(input);

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('cat-1');
    expect(result[0].name).toBe('jewelry');
    expect(result[1].id).toBe('cat-3');
    expect(result[1].name).toBe('Pottery & Ceramics');
  });

  it('excludes inactive categories and invalid IDs', () => {
    const input: ProductCategory[] = [
      makeCategory('cat-1', 'Jewelry', { is_active: false }),
      makeCategory('   ', 'Leather Crafts'),
      makeCategory('cat-2', 'Home Decorations'),
    ];

    const result = filterApprovedHomeCategories(input);

    expect(result.map((c) => c.id)).toEqual(['cat-2']);
  });
});
