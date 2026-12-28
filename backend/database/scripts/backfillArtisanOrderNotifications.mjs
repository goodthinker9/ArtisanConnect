/**
 * Historical artisan order-notification backfill (DRY RUN by default).
 *
 * Usage:
 *   node backend/database/scripts/backfillArtisanOrderNotifications.mjs \
 *     --artisan-profile-id ebd9b2a4-24f6-455e-9038-95062c7774ff
 *
 *   Add --execute to perform writes. Without --execute the script is a dry run
 *   and performs NO database writes.
 *
 * Core logic lives in runBackfill(), which accepts an injectable PostgreSQL
 * client so tests can use a mocked client without touching a real database.
 */

import { resolve, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import dotenv from 'dotenv';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../.env') });

const { Client } = pg;

export const DEVELOPMENT_PROJECT_REF = 'qircypjvbynwukinqyfa';
export const TARGET_ARTISAN_PROFILE_ID_DEFAULT = 'ebd9b2a4-24f6-455e-9038-95062c7774ff';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function parseArgs(argv) {
  const args = { execute: false, artisanProfileId: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--execute') {
      args.execute = true;
    } else if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (
      token === '--artisan-profile-id' ||
      token === '--artisan-profile' ||
      token === '--target-artisan'
    ) {
      args.artisanProfileId = argv[i + 1] ?? null;
      i += 1;
    } else if (
      token.startsWith('--artisan-profile-id=') ||
      token.startsWith('--artisan-profile=')
    ) {
      args.artisanProfileId = token.split('=')[1] ?? null;
    } else {
      args.unknown = args.unknown || [];
      args.unknown.push(token);
    }
  }
  return args;
}

export function extractProjectRefFromSupabaseUrl(url) {
  if (typeof url !== 'string' || url.trim() === '') return null;
  try {
    const parsed = new URL(url.trim());
    const match = parsed.hostname.match(/^([a-z0-9]+)\.supabase\.co$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function verifyDevelopmentProject({ supabaseUrl, directUrl, nodeEnv }) {
  const errors = [];
  const ref = extractProjectRefFromSupabaseUrl(supabaseUrl);
  if (!ref) {
    errors.push('SUPABASE_URL is missing or not a Supabase project URL.');
  } else if (ref !== DEVELOPMENT_PROJECT_REF) {
    errors.push(
      `SUPABASE_URL project ref "${ref}" does not match the development project ref.`
    );
  }
  if (typeof directUrl !== 'string' || directUrl.trim() === '') {
    errors.push('DIRECT_URL is missing.');
  } else if (!directUrl.includes(DEVELOPMENT_PROJECT_REF)) {
    errors.push('DIRECT_URL does not target the development project.');
  }
  if (nodeEnv === 'production') {
    errors.push('NODE_ENV is production; refusing to run against a production target.');
  }
  return { ok: errors.length === 0, errors, ref };
}

function redactConnectionString(value) {
  if (typeof value !== 'string') return '(missing)';
  const refMatch = value.match(/postgres\.([a-z0-9]+):/i);
  if (refMatch) return `postgres.${refMatch[1]}:***@...`;
  return '***';
}

/**
 * Core backfill logic. Accepts an injectable client.
 *
 * @param {object} options
 * @param {object} options.client - PostgreSQL client with async query(sql, params).
 * @param {string} options.artisanProfileId - Target artisan profile UUID.
 * @param {boolean} [options.execute=false] - When false, dry run (no writes).
 * @param {boolean} [options.log=true] - When false, suppress console output.
 * @returns {Promise<object>} Structured result for tests and reporting.
 */
export async function runBackfill({ client, artisanProfileId, execute = false, log = true }) {
  const L = log ? (...a) => console.log(...a) : () => {};

  if (!validateUuid(artisanProfileId)) {
    throw new Error('A valid artisan profile UUID is required.');
  }
  const targetId = artisanProfileId.trim().toLowerCase();

  // 1. Verify target artisan profile.
  const artisanRes = await client.query(
    `SELECT ap.id, ap.business_name, ap.verification_status, ap.user_id,
            u.role, u.account_status
     FROM public.artisan_profiles ap
     JOIN public.users u ON u.id = ap.user_id
     WHERE ap.id = $1::uuid`,
    [targetId]
  );
  if (!artisanRes.rows || artisanRes.rows.length === 0) {
    throw new Error(`Artisan profile not found: ${targetId}`);
  }
  const artisan = artisanRes.rows[0];
  if (artisan.account_status !== 'active') {
    throw new Error(`Artisan user account is not active: ${artisan.account_status}`);
  }
  if (artisan.role !== 'artisan' && artisan.role !== 'admin') {
    throw new Error(`Artisan user role is not artisan/admin: ${artisan.role}`);
  }
  if (artisan.verification_status !== 'approved') {
    throw new Error(`Artisan is not approved: ${artisan.verification_status}`);
  }

  // 2. All orders containing at least one item for the target artisan.
  const allOrdersRes = await client.query(
    `SELECT DISTINCT o.id, o.order_reference, o.order_status
     FROM public.orders o
     JOIN public.order_items oi ON oi.order_id = o.id
     WHERE oi.artisan_profile_id = $1::uuid
     ORDER BY o.id`,
    [targetId]
  );
  const allOrders = allOrdersRes.rows || [];

  // 3. Verified successful payment per order.
  const verifiedMap = new Map();
  if (allOrders.length > 0) {
    const payRes = await client.query(
      `SELECT order_id,
              BOOL_OR(payment_status = 'succeeded' AND is_server_verified = TRUE) AS has_verified
       FROM public.payments
       WHERE order_id = ANY($1::uuid[])
       GROUP BY order_id`,
      [allOrders.map((o) => o.id)]
    );
    for (const row of payRes.rows || []) {
      verifiedMap.set(row.order_id, row.has_verified === true);
    }
  }

  // 4. Distinct artisans per order (all artisans, not only target).
  const artisansByOrder = new Map();
  if (allOrders.length > 0) {
    const artRes = await client.query(
      `SELECT DISTINCT oi.order_id, oi.artisan_profile_id, ap.user_id
       FROM public.order_items oi
       JOIN public.artisan_profiles ap ON ap.id = oi.artisan_profile_id
       WHERE oi.order_id = ANY($1::uuid[])
       ORDER BY oi.order_id, oi.artisan_profile_id`,
      [allOrders.map((o) => o.id)]
    );
    for (const row of artRes.rows || []) {
      if (!artisansByOrder.has(row.order_id)) artisansByOrder.set(row.order_id, []);
      artisansByOrder.get(row.order_id).push({
        artisanProfileId: row.artisan_profile_id,
        userId: row.user_id,
      });
    }
  }

  // 5. Business names for all artisans involved.
  const allArtisanIds = [
    ...new Set(
      [...artisansByOrder.values()].flat().map((a) => a.artisanProfileId)
    ),
  ];
  const bizMap = new Map();
  if (allArtisanIds.length > 0) {
    const bizRes = await client.query(
      `SELECT id, business_name FROM public.artisan_profiles WHERE id = ANY($1::uuid[])`,
      [allArtisanIds]
    );
    for (const row of bizRes.rows || []) {
      bizMap.set(row.id, row.business_name);
    }
  }

  // 6. Existing idempotency keys for all artisan/order combinations.
  const keyList = [];
  for (const order of allOrders) {
    const artisans = artisansByOrder.get(order.id) || [];
    for (const a of artisans) {
      keyList.push(`new_order_received:${order.id}:${a.artisanProfileId}`);
    }
  }
  const existingKeys = new Set();
  if (keyList.length > 0) {
    const keyRes = await client.query(
      `SELECT idempotency_key FROM public.notifications WHERE idempotency_key = ANY($1::text[])`,
      [keyList]
    );
    for (const row of keyRes.rows || []) {
      existingKeys.add(row.idempotency_key);
    }
  }

  // 7. Classify orders.
  const skippedCancelled = [];
  const skippedNoPayment = [];
  const eligible = [];
  for (const order of allOrders) {
    if (order.order_status === 'cancelled') {
      skippedCancelled.push(order);
      continue;
    }
    const hasVerified = verifiedMap.get(order.id) === true;
    if (!hasVerified) {
      skippedNoPayment.push(order);
      continue;
    }
    const artisans = artisansByOrder.get(order.id) || [];
    const artisanReports = artisans.map((a) => {
      const key = `new_order_received:${order.id}:${a.artisanProfileId}`;
      const keyExists = existingKeys.has(key);
      return {
        artisanProfileId: a.artisanProfileId,
        userId: a.userId,
        businessName: bizMap.get(a.artisanProfileId) ?? null,
        isTarget: a.artisanProfileId === targetId,
        idempotencyKey: key,
        alreadyExists: keyExists,
        wouldCreate: !keyExists,
      };
    });
    eligible.push({
      orderId: order.id,
      orderReference: order.order_reference,
      orderStatus: order.order_status,
      artisans: artisanReports,
    });
  }

  // 8. Totals.
  let targetAlreadyPresent = 0;
  let targetMissing = 0;
  let coAlreadyPresent = 0;
  let coMissing = 0;
  for (const order of eligible) {
    for (const a of order.artisans) {
      if (a.isTarget) {
        if (a.alreadyExists) targetAlreadyPresent += 1;
        else targetMissing += 1;
      } else {
        if (a.alreadyExists) coAlreadyPresent += 1;
        else coMissing += 1;
      }
    }
  }
  const totalExpectedCreated = targetMissing + coMissing;

  const result = {
    mode: execute ? 'execute' : 'dry-run',
    artisan: {
      id: artisan.id,
      businessName: artisan.business_name,
      userId: artisan.user_id,
      verificationStatus: artisan.verification_status,
      accountStatus: artisan.account_status,
      role: artisan.role,
    },
    ordersWithTargetItems: allOrders.length,
    skippedCancelled: skippedCancelled.map((o) => ({ id: o.id, ref: o.order_reference })),
    skippedNoVerifiedPayment: skippedNoPayment.map((o) => ({ id: o.id, ref: o.order_reference })),
    eligibleOrders: eligible,
    totals: {
      ordersWithTargetItems: allOrders.length,
      skippedCancelled: skippedCancelled.length,
      skippedNoVerifiedPayment: skippedNoPayment.length,
      eligible: eligible.length,
      targetAlreadyPresent,
      targetMissing,
      coArtisanAlreadyPresent: coAlreadyPresent,
      coArtisanMissing: coMissing,
      totalExpectedCreated,
    },
    executed: [],
  };

  // 9. Reporting.
  L('================================================================');
  L(' ArtisanConnect Historical Artisan Notification Backfill');
  L('================================================================');
  L('Mode:', execute ? 'EXECUTE (writes enabled)' : 'DRY RUN (no writes)');
  L('');
  L('Target artisan profile:');
  L('  Profile ID          :', artisan.id);
  L('  Business name       :', artisan.business_name);
  L('  User ID             :', artisan.user_id);
  L('  Verification status :', artisan.verification_status);
  L('  Account status      :', artisan.account_status);
  L('  Role                :', artisan.role);
  L('');
  L('WARNING: The execution calls notify_order_paid_to_artisans(order_id),');
  L('which processes every distinct artisan on the order. Selecting one target');
  L('artisan does not restrict notification creation to that artisan.');
  L('');
  L('Eligible historical orders (verified payment, not cancelled, has target artisan item):');
  if (eligible.length === 0) {
    L('  (none)');
  } else {
    for (const order of eligible) {
      L(`  - Order ref: ${order.orderReference}`);
      L(`      order_id            : ${order.orderId}`);
      L(`      order_status        : ${order.orderStatus}`);
      L(`      payment_verified    : yes`);
      L('      Recipients (all distinct artisans on this order):');
      for (const a of order.artisans) {
        const label = a.isTarget ? ' (TARGET: Shiro Meda)' : ' (CO-ARTISAN)';
        const name = a.businessName ? ` - ${a.businessName}` : '';
        L(`        - ${a.artisanProfileId}${name}${label}`);
        L(`            idempotency key : ${a.idempotencyKey}`);
        L(`            already exists  : ${a.alreadyExists ? 'yes' : 'no'}`);
        L(`            execution       : ${a.wouldCreate ? 'CREATE new notification' : 'reuse existing notification'}`);
      }
    }
  }
  L('');
  L('Summary:');
  L('  Orders with target artisan items :', allOrders.length);
  L('  Skipped - cancelled orders       :', skippedCancelled.length);
  L('  Skipped - no verified payment    :', skippedNoPayment.length);
  L('  Eligible orders                 :', eligible.length);
  L('  Target already present          :', targetAlreadyPresent);
  L('  Target missing                  :', targetMissing);
  L('  Co-artisan already present      :', coAlreadyPresent);
  L('  Co-artisan missing              :', coMissing);
  L('  Total expected to be created    :', totalExpectedCreated);
  if (skippedCancelled.length > 0) {
    L('  Cancelled order refs:', skippedCancelled.map((o) => o.order_reference).join(', '));
  }
  if (skippedNoPayment.length > 0) {
    L('  No-verified-payment order refs:', skippedNoPayment.map((o) => o.order_reference).join(', '));
  }
  L('');

  if (!execute) {
    L('DRY RUN: no database records were written.');
    L('Re-run with --execute to apply the backfill.');
    return result;
  }

  // Execute mode.
  L('EXECUTE mode: calling public.notify_order_paid_to_artisans for eligible orders...');
  for (const order of eligible) {
    await client.query('BEGIN');
    try {
      await client.query('SET LOCAL ROLE service_role');
      await client.query(
        `SELECT set_config('request.jwt.claims', $1, true)`,
        [JSON.stringify({ role: 'service_role' })]
      );
      const r = await client.query(
        `SELECT public.notify_order_paid_to_artisans($1::uuid) AS n`,
        [order.orderId]
      );
      const n = r.rows && r.rows[0] ? r.rows[0].n : null;
      await client.query('COMMIT');
      result.executed.push({ orderId: order.orderId, orderReference: order.orderReference, functionReturned: n });
      L(`  [ok] ${order.orderReference} -> function returned ${n}`);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      L(`  [fail] ${order.orderReference}: ${err instanceof Error ? err.message : err}`);
      throw err;
    }
  }
  L('');
  L('Execution complete.');
  L('  Orders processed :', result.executed.length);
  return result;
}

function printUsage() {
  console.log('Usage:');
  console.log('  node backend/database/scripts/backfillArtisanOrderNotifications.mjs \\');
  console.log('    --artisan-profile-id <uuid> [--execute]');
  console.log('');
  console.log('Defaults to DRY RUN. Pass --execute to perform writes.');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    process.exit(0);
  }
  if (args.unknown && args.unknown.length > 0) {
    console.error('Unknown arguments:', args.unknown.join(', '));
    printUsage();
    process.exit(1);
  }
  if (!args.artisanProfileId || !validateUuid(args.artisanProfileId)) {
    console.error('A valid --artisan-profile-id UUID is required.');
    printUsage();
    process.exit(1);
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const directUrl = process.env.DIRECT_URL;
  const nodeEnv = process.env.NODE_ENV;
  const verification = verifyDevelopmentProject({ supabaseUrl, directUrl, nodeEnv });
  if (!verification.ok) {
    console.error('Development database verification failed:');
    for (const err of verification.errors) console.error('  - ' + err);
    process.exit(1);
  }

  const client = new Client({ connectionString: directUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const result = await runBackfill({
      client,
      artisanProfileId: args.artisanProfileId,
      execute: args.execute,
      log: true,
    });
    if (!args.execute) {
      // dry run; nothing else.
    }
    return result;
  } finally {
    await client.end().catch(() => {});
  }
}

const isMain =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err) => {
    console.error('Backfill failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
