function generateRandomToken(): string {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return (
    Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10)
  );
}

function buildScopedIdempotencyKey(
  prefix: string,
  firstId: string,
  secondId: string | null,
  secondFallback: string
): string {
  const partOne = firstId.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'cust';
  const partTwo =
    (secondId ?? secondFallback).replace(/[^a-z0-9]/gi, '').slice(0, 8) ||
    secondFallback;
  const timePart = Date.now().toString(36);
  const randomPart = generateRandomToken();

  return `${prefix}-${partOne}-${partTwo}-${timePart}-${randomPart}`.slice(0, 128);
}

/**
 * Generates a unique, trimmed idempotency key within the backend's 1–128 char
 * limit (`chk_orders_idempotency_key_valid`) without requiring native UUID packages.
 */
export function generateCheckoutIdempotencyKey(
  customerId: string,
  cartId: string | null
): string {
  return buildScopedIdempotencyKey('ac', customerId, cartId, 'cart');
}

/**
 * Generates a dedicated payment initiation idempotency key within the backend's
 * 1–128 char limit (`chk_payments_idempotency_key_valid`), scoped to an attempt.
 * Keep the returned key across retries of an uncertain request and generate a new
 * key only after a terminal failed or cancelled payment attempt.
 */
export function generatePaymentIdempotencyKey(
  customerId: string,
  orderId: string
): string {
  return buildScopedIdempotencyKey('pay', customerId, orderId, 'order');
}
