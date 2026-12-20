import { PoolClient } from 'pg';

import { withAuthenticatedUser } from '../../config/db';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { AddCartItemInput, UpdateCartItemInput } from './cart.schemas';

export interface CartSelectedOption {
  option_name: string;
  value: string;
}

export interface CartItemRecord {
  id: string;
  product_variant_id: string;
  product_id: string | null;
  product_name: string | null;
  product_slug: string | null;
  category_id: string | null;
  category_name: string | null;
  artisan_profile_id: string | null;
  artisan_name: string | null;
  artisan_is_accepting_orders: boolean | null;
  variant_title: string | null;
  selected_options: CartSelectedOption[];
  primary_image_url: string | null;
  quantity: number;
  unit_price_etb: number | null;
  line_total_etb: number | null;
  stock_quantity: number | null;
  is_variant_available: boolean;
  is_purchasable: boolean;
  unavailable_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerCartView {
  id: string | null;
  status: 'active';
  currency: 'ETB';
  items: CartItemRecord[];
  total_quantity: number;
  available_item_count: number;
  unavailable_item_count: number;
  subtotal_etb: number;
  has_unavailable_items: boolean;
}

export interface AddCartItemResult {
  item_id: string;
  cart: CustomerCartView;
}

export interface RemoveCartItemResult {
  deleted_item_id: string;
  cart: CustomerCartView;
}

export interface ClearCartResult {
  cleared: true;
  cart: CustomerCartView;
}

interface VariantEligibilityRow {
  id: string;
  product_id: string;
  price_etb: string;
  stock_quantity: number;
  is_available: boolean;
  product_status: string;
  category_is_active: boolean;
  artisan_verification_status: string;
  artisan_is_accepting_orders: boolean;
  is_eligible_artisan: boolean;
}

function buildPublicStorageUrl(bucket: string, objectPath: string): string {
  return `${env.SUPABASE_URL}/storage/v1/object/public/${bucket}/${objectPath}`;
}

function roundEtb(value: number): number {
  return Math.round(value * 100) / 100;
}

function logDbError(operation: string, err: unknown): void {
  const dbErr = err as { code?: string; constraint?: string };
  console.error(`Database error during ${operation}:`, {
    code: dbErr?.code ?? null,
    constraint: dbErr?.constraint ?? null,
  });
}

function mapTriggerError(err: unknown): AppError | null {
  const pgErr = err as { code?: string; message?: string };
  if (pgErr?.code !== 'P0001') {
    return null;
  }
  const msg = (pgErr.message ?? '').toLowerCase();
  if (msg.includes('exceeds available stock')) {
    return new AppError(409, 'INSUFFICIENT_STOCK', pgErr.message || 'Insufficient stock.');
  }
  if (msg.includes('out of stock') || msg.includes('unavailable')) {
    return new AppError(
      409,
      'VARIANT_UNAVAILABLE',
      pgErr.message || 'Selected variant is out of stock or unavailable.'
    );
  }
  if (msg.includes('not currently available')) {
    return new AppError(
      404,
      'VARIANT_NOT_FOUND',
      'Product variant not found or is no longer available.'
    );
  }
  return new AppError(409, 'CART_VALIDATION_ERROR', pgErr.message || 'Cart rule violated.');
}

async function lockOrCreateActiveCart(
  client: PoolClient,
  customerId: string
): Promise<string> {
  const upsertRes = await client.query<{ id: string }>(
    `INSERT INTO public.carts (customer_id, status)
     VALUES ($1, 'active')
     ON CONFLICT (customer_id) WHERE status = 'active'
     DO UPDATE SET updated_at = timezone('utc', now())
     RETURNING id`,
    [customerId]
  );
  const cartId = upsertRes.rows[0].id;

  // Ensure an exclusive row lock on this customer's active cart for the
  // remainder of the transaction so concurrent cart writes serialize cleanly.
  await client.query(`SELECT id FROM public.carts WHERE id = $1 FOR UPDATE`, [cartId]);
  return cartId;
}

async function lockActiveCart(
  client: PoolClient,
  customerId: string
): Promise<string | null> {
  const res = await client.query<{ id: string }>(
    `SELECT id
     FROM public.carts
     WHERE customer_id = $1 AND status = 'active'
     FOR UPDATE`,
    [customerId]
  );
  return res.rows[0]?.id ?? null;
}

async function validateVariantForPurchase(
  client: PoolClient,
  variantId: string,
  targetQuantity: number
): Promise<VariantEligibilityRow> {
  const res = await client.query<VariantEligibilityRow>(
    `SELECT pv.id,
            pv.product_id,
            pv.price_etb,
            pv.stock_quantity,
            pv.is_available,
            p.status AS product_status,
            c.is_active AS category_is_active,
            ap.verification_status AS artisan_verification_status,
            ap.is_accepting_orders AS artisan_is_accepting_orders,
            public.is_public_eligible_artisan(p.artisan_profile_id) AS is_eligible_artisan
     FROM public.product_variants pv
     JOIN public.products p ON p.id = pv.product_id
     JOIN public.categories c ON c.id = p.category_id
     JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
     WHERE pv.id = $1`,
    [variantId]
  );

  const row = res.rows[0];
  if (
    !row ||
    row.product_status !== 'published' ||
    !row.category_is_active ||
    !row.is_eligible_artisan ||
    row.artisan_verification_status !== 'approved'
  ) {
    throw new AppError(
      404,
      'VARIANT_NOT_FOUND',
      'Product variant not found or is no longer available.'
    );
  }

  if (!row.artisan_is_accepting_orders) {
    throw new AppError(
      409,
      'ARTISAN_NOT_ACCEPTING_ORDERS',
      'This artisan is not currently accepting orders.'
    );
  }

  if (!row.is_available) {
    throw new AppError(
      409,
      'VARIANT_UNAVAILABLE',
      'Selected product variant is currently unavailable.'
    );
  }

  if (row.stock_quantity <= 0) {
    throw new AppError(
      409,
      'INSUFFICIENT_STOCK',
      'Selected product variant is out of stock.'
    );
  }

  if (targetQuantity > row.stock_quantity) {
    throw new AppError(
      409,
      'INSUFFICIENT_STOCK',
      `Requested quantity (${targetQuantity}) exceeds available stock (${row.stock_quantity}).`
    );
  }

  return row;
}

async function loadPrimaryImagesByProductIds(
  client: PoolClient,
  productIds: string[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (productIds.length === 0) return map;

  const res = await client.query<{
    product_id: string;
    storage_bucket: string;
    storage_path: string;
  }>(
    `SELECT product_id, storage_bucket, storage_path
     FROM public.product_images
     WHERE product_id = ANY($1::uuid[])
     ORDER BY product_id ASC, is_primary DESC, display_order ASC, created_at ASC, id ASC`,
    [productIds]
  );

  for (const row of res.rows) {
    if (!map.has(row.product_id)) {
      map.set(row.product_id, buildPublicStorageUrl(row.storage_bucket, row.storage_path));
    }
  }
  return map;
}

async function loadSelectedOptionsByVariantIds(
  client: PoolClient,
  variantIds: string[]
): Promise<Map<string, CartSelectedOption[]>> {
  const map = new Map<string, CartSelectedOption[]>();
  if (variantIds.length === 0) return map;

  const res = await client.query<{
    variant_id: string;
    option_name: string;
    value: string;
  }>(
    `SELECT vov.variant_id,
            po.name AS option_name,
            pov.value
     FROM public.variant_option_values vov
     JOIN public.product_options po ON po.id = vov.option_id
     JOIN public.product_option_values pov ON pov.id = vov.option_value_id
     WHERE vov.variant_id = ANY($1::uuid[])
     ORDER BY po.display_order ASC, pov.display_order ASC, pov.id ASC`,
    [variantIds]
  );

  for (const row of res.rows) {
    const list = map.get(row.variant_id) ?? [];
    list.push({
      option_name: row.option_name,
      value: row.value,
    });
    map.set(row.variant_id, list);
  }
  return map;
}

function resolveUnavailableReason(row: {
  visible_variant_id: string | null;
  product_id: string | null;
  product_status: string | null;
  category_is_active: boolean | null;
  is_eligible_artisan: boolean;
  artisan_is_accepting_orders: boolean | null;
  variant_is_available: boolean | null;
  variant_stock_quantity: number | null;
  quantity: number;
}): string | null {
  if (!row.visible_variant_id || !row.product_id || row.product_status !== 'published') {
    return 'This product is no longer published or available.';
  }
  if (!row.category_is_active) {
    return 'This product category is currently inactive.';
  }
  if (!row.is_eligible_artisan) {
    return 'This artisan shop is currently unavailable.';
  }
  if (row.artisan_is_accepting_orders === false) {
    return 'This artisan is not currently accepting orders.';
  }
  if (row.variant_is_available !== true) {
    return 'The selected product variant is currently unavailable.';
  }
  if (row.variant_stock_quantity === null || row.variant_stock_quantity <= 0) {
    return 'No stock remaining for this item.';
  }
  if (row.quantity > row.variant_stock_quantity) {
    return `Requested quantity (${row.quantity}) exceeds available stock (${row.variant_stock_quantity}).`;
  }
  return null;
}

async function loadCartView(
  client: PoolClient,
  customerId: string
): Promise<CustomerCartView> {
  const cartRes = await client.query<{ id: string }>(
    `SELECT id
     FROM public.carts
     WHERE customer_id = $1 AND status = 'active'`,
    [customerId]
  );

  const cartId = cartRes.rows[0]?.id ?? null;
  if (!cartId) {
    return {
      id: null,
      status: 'active',
      currency: 'ETB',
      items: [],
      total_quantity: 0,
      available_item_count: 0,
      unavailable_item_count: 0,
      subtotal_etb: 0,
      has_unavailable_items: false,
    };
  }

  // LEFT JOINs preserve cart items even when a product/variant/category
  // becomes unpublished or hidden by public catalog RLS, so the customer
  // can inspect and remove unavailable items cleanly.
  const rowsRes = await client.query<{
    id: string;
    product_variant_id: string;
    quantity: number;
    created_at: string;
    updated_at: string;
    visible_variant_id: string | null;
    variant_title: string | null;
    variant_price_etb: string | null;
    variant_stock_quantity: number | null;
    variant_is_available: boolean | null;
    product_id: string | null;
    product_name: string | null;
    product_slug: string | null;
    product_status: string | null;
    category_id: string | null;
    category_name: string | null;
    category_is_active: boolean | null;
    artisan_profile_id: string | null;
    artisan_name: string | null;
    artisan_is_accepting_orders: boolean | null;
    is_eligible_artisan: boolean;
  }>(
    `SELECT ci.id,
            ci.product_variant_id,
            ci.quantity,
            ci.created_at,
            ci.updated_at,
            pv.id AS visible_variant_id,
            pv.title AS variant_title,
            pv.price_etb AS variant_price_etb,
            pv.stock_quantity AS variant_stock_quantity,
            pv.is_available AS variant_is_available,
            p.id AS product_id,
            p.name AS product_name,
            p.slug AS product_slug,
            p.status AS product_status,
            c.id AS category_id,
            c.name AS category_name,
            c.is_active AS category_is_active,
            ap.id AS artisan_profile_id,
            ap.business_name AS artisan_name,
            ap.is_accepting_orders AS artisan_is_accepting_orders,
            CASE
              WHEN p.artisan_profile_id IS NOT NULL
                THEN public.is_public_eligible_artisan(p.artisan_profile_id)
              ELSE FALSE
            END AS is_eligible_artisan
     FROM public.cart_items ci
     LEFT JOIN public.product_variants pv ON pv.id = ci.product_variant_id
     LEFT JOIN public.products p ON p.id = pv.product_id
     LEFT JOIN public.categories c ON c.id = p.category_id
     LEFT JOIN public.artisan_profiles ap ON ap.id = p.artisan_profile_id
     WHERE ci.cart_id = $1
     ORDER BY ci.created_at ASC, ci.id ASC`,
    [cartId]
  );

  const visibleProductIds = Array.from(
    new Set(
      rowsRes.rows
        .map((r) => r.product_id)
        .filter((id): id is string => typeof id === 'string')
    )
  );
  const visibleVariantIds = Array.from(
    new Set(
      rowsRes.rows
        .map((r) => r.visible_variant_id)
        .filter((id): id is string => typeof id === 'string')
    )
  );

  const imagesByProduct = await loadPrimaryImagesByProductIds(client, visibleProductIds);
  const optionsByVariant = await loadSelectedOptionsByVariantIds(client, visibleVariantIds);

  let totalQuantity = 0;
  let availableItemCount = 0;
  let unavailableItemCount = 0;
  let subtotalEtb = 0;

  const items: CartItemRecord[] = rowsRes.rows.map((row) => {
    const unavailableReason = resolveUnavailableReason(row);
    const isPurchasable = unavailableReason === null;
    const unitPrice =
      row.variant_price_etb !== null ? Number(row.variant_price_etb) : null;
    const lineTotal =
      unitPrice !== null ? roundEtb(unitPrice * row.quantity) : null;

    totalQuantity += row.quantity;
    if (isPurchasable && lineTotal !== null) {
      availableItemCount += 1;
      subtotalEtb = roundEtb(subtotalEtb + lineTotal);
    } else {
      unavailableItemCount += 1;
    }

    return {
      id: row.id,
      product_variant_id: row.product_variant_id,
      product_id: row.product_id,
      product_name: row.product_name,
      product_slug: row.product_slug,
      category_id: row.category_id,
      category_name: row.category_name,
      artisan_profile_id: row.artisan_profile_id,
      artisan_name: row.artisan_name,
      artisan_is_accepting_orders: row.artisan_is_accepting_orders,
      variant_title: row.variant_title,
      selected_options: row.visible_variant_id
        ? optionsByVariant.get(row.visible_variant_id) ?? []
        : [],
      primary_image_url: row.product_id
        ? imagesByProduct.get(row.product_id) ?? null
        : null,
      quantity: row.quantity,
      unit_price_etb: unitPrice,
      line_total_etb: lineTotal,
      stock_quantity: row.variant_stock_quantity,
      is_variant_available: row.variant_is_available === true,
      is_purchasable: isPurchasable,
      unavailable_reason: unavailableReason,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  });

  return {
    id: cartId,
    status: 'active',
    currency: 'ETB',
    items,
    total_quantity: totalQuantity,
    available_item_count: availableItemCount,
    unavailable_item_count: unavailableItemCount,
    subtotal_etb: subtotalEtb,
    has_unavailable_items: unavailableItemCount > 0,
  };
}

export async function getCustomerCart(customerId: string): Promise<CustomerCartView> {
  return withAuthenticatedUser(customerId, async (client) => {
    try {
      return await loadCartView(client, customerId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('getCustomerCart', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to retrieve shopping cart.');
    }
  });
}

export async function addCustomerCartItem(
  customerId: string,
  input: AddCartItemInput
): Promise<AddCartItemResult> {
  return withAuthenticatedUser(customerId, async (client) => {
    try {
      const cartId = await lockOrCreateActiveCart(client, customerId);

      const existingRes = await client.query<{ id: string; quantity: number }>(
        `SELECT id, quantity
         FROM public.cart_items
         WHERE cart_id = $1 AND product_variant_id = $2`,
        [cartId, input.product_variant_id]
      );
      const existingQty = existingRes.rows[0]?.quantity ?? 0;
      const targetQuantity = existingQty + input.quantity;

      await validateVariantForPurchase(client, input.product_variant_id, targetQuantity);

      const upsertRes = await client.query<{ id: string }>(
        `INSERT INTO public.cart_items (cart_id, product_variant_id, quantity)
         VALUES ($1, $2, $3)
         ON CONFLICT (cart_id, product_variant_id)
         DO UPDATE SET
           quantity = public.cart_items.quantity + EXCLUDED.quantity,
           updated_at = timezone('utc', now())
         RETURNING id`,
        [cartId, input.product_variant_id, input.quantity]
      );

      const cart = await loadCartView(client, customerId);
      return {
        item_id: upsertRes.rows[0].id,
        cart,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapTriggerError(err);
      if (mapped) throw mapped;
      logDbError('addCustomerCartItem', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to add item to cart.');
    }
  });
}

export async function updateCustomerCartItem(
  customerId: string,
  itemId: string,
  input: UpdateCartItemInput
): Promise<CustomerCartView> {
  return withAuthenticatedUser(customerId, async (client) => {
    try {
      const cartId = await lockActiveCart(client, customerId);
      if (!cartId) {
        throw new AppError(404, 'CART_ITEM_NOT_FOUND', 'Cart item not found.');
      }

      const itemRes = await client.query<{
        id: string;
        product_variant_id: string;
      }>(
        `SELECT id, product_variant_id
         FROM public.cart_items
         WHERE id = $1 AND cart_id = $2`,
        [itemId, cartId]
      );
      const existingItem = itemRes.rows[0];
      if (!existingItem) {
        throw new AppError(404, 'CART_ITEM_NOT_FOUND', 'Cart item not found.');
      }

      await validateVariantForPurchase(
        client,
        existingItem.product_variant_id,
        input.quantity
      );

      await client.query(
        `UPDATE public.cart_items
         SET quantity = $1
         WHERE id = $2 AND cart_id = $3`,
        [input.quantity, itemId, cartId]
      );

      return await loadCartView(client, customerId);
    } catch (err) {
      if (err instanceof AppError) throw err;
      const mapped = mapTriggerError(err);
      if (mapped) throw mapped;
      logDbError('updateCustomerCartItem', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to update cart item.');
    }
  });
}

export async function deleteCustomerCartItem(
  customerId: string,
  itemId: string
): Promise<RemoveCartItemResult> {
  return withAuthenticatedUser(customerId, async (client) => {
    try {
      const cartId = await lockActiveCart(client, customerId);
      if (!cartId) {
        throw new AppError(404, 'CART_ITEM_NOT_FOUND', 'Cart item not found.');
      }

      const delRes = await client.query<{ id: string }>(
        `DELETE FROM public.cart_items
         WHERE id = $1 AND cart_id = $2
         RETURNING id`,
        [itemId, cartId]
      );

      if (!delRes.rows[0]) {
        throw new AppError(404, 'CART_ITEM_NOT_FOUND', 'Cart item not found.');
      }

      const cart = await loadCartView(client, customerId);
      return {
        deleted_item_id: delRes.rows[0].id,
        cart,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('deleteCustomerCartItem', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to remove cart item.');
    }
  });
}

export async function clearCustomerCart(customerId: string): Promise<ClearCartResult> {
  return withAuthenticatedUser(customerId, async (client) => {
    try {
      const cartId = await lockActiveCart(client, customerId);
      if (cartId) {
        await client.query(`DELETE FROM public.cart_items WHERE cart_id = $1`, [cartId]);
      }
      const cart = await loadCartView(client, customerId);
      return {
        cleared: true,
        cart,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logDbError('clearCustomerCart', err);
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to clear shopping cart.');
    }
  });
}
