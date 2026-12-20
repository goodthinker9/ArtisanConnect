/**
 * Generates a unique, trimmed idempotency key within the backend's 1–128 char
 * limit (`chk_orders_idempotency_key_valid`) without requiring native UUID packages.
 */
export function generateCheckoutIdempotencyKey(
  customerId: string,
  cartId: string | null
): string {
  const userPart = customerId.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'cust';
  const cartPart = (cartId ?? 'cart').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'cart';
  const timePart = Date.now().toString(36);

  let randomPart = '';
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    cryptoObj.getRandomValues(bytes);
    randomPart = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    randomPart =
      Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  }

  return `ac-${userPart}-${cartPart}-${timePart}-${randomPart}`.slice(0, 128);
}
