import React from 'react';

jest.mock('@/services/productsApi', () => ({
  listPublicProducts: jest.fn(),
  formatCatalogError: (e: any) => String(e),
  toProductCardItem: (p: any) => p,
}));

import { listPublicProducts } from '@/services/productsApi';
const m = listPublicProducts as jest.MockedFunction<typeof listPublicProducts>;

beforeEach(() => {
  jest.resetAllMocks();
  m.mockResolvedValue({ products: [], pagination: { page: 1, limit: 12, total: 0, total_pages: 0 } } as any);
});

test('first leaves implOnce resolved', async () => {
  let resolveFn: any;
  const p = new Promise(res => { resolveFn = res; });
  m.mockResolvedValueOnce({ products: [{ id: 'x' }], pagination: { page: 1 } } as any);
  m.mockImplementationOnce(() => p as any);
  await m();
  const second = m();
  resolveFn({ products: [{ id: 'y' }], pagination: { page: 1 } });
  await second;
  // flush
  await new Promise(r => setTimeout(r, 0));
});

test('second initial', async () => {
  const r = await m();
  console.log('second got', JSON.stringify(r));
  expect(r.products).toEqual([]);
});