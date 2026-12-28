import assert from 'assert';

// @ts-ignore - .mjs script has no type declarations
const modPromise = import('../../database/scripts/backfillArtisanOrderNotifications.mjs');

type BackfillModule = {
  parseArgs: (argv: string[]) => any;
  validateUuid: (value: unknown) => boolean;
  extractProjectRefFromSupabaseUrl: (url: unknown) => string | null;
  verifyDevelopmentProject: (input: any) => { ok: boolean; errors: string[]; ref: string | null };
  runBackfill: (options: any) => Promise<any>;
  DEVELOPMENT_PROJECT_REF: string;
};

const TARGET_PROFILE_ID = '11111111-1111-1111-1111-111111111111';
const CO_PROFILE_ID = '22222222-2222-2222-2222-222222222222';
const ORDER_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const TARGET_USER_ID = '33333333-3333-3333-3333-333333333333';
const CO_USER_ID = '44444444-4444-4444-4444-444444444444';

const targetArtisanRow = {
  id: TARGET_PROFILE_ID,
  business_name: 'Shiro Meda',
  verification_status: 'approved',
  user_id: TARGET_USER_ID,
  role: 'artisan',
  account_status: 'active',
};

const orderRow = {
  id: ORDER_ID,
  order_reference: 'ORD-001',
  order_status: 'confirmed',
};

const verifiedPaymentRow = {
  order_id: ORDER_ID,
  has_verified: true,
};

const unverifiedPaymentRow = {
  order_id: ORDER_ID,
  has_verified: false,
};

const targetArtisanOnOrder = {
  order_id: ORDER_ID,
  artisan_profile_id: TARGET_PROFILE_ID,
  user_id: TARGET_USER_ID,
};

const coArtisanOnOrder = {
  order_id: ORDER_ID,
  artisan_profile_id: CO_PROFILE_ID,
  user_id: CO_USER_ID,
};

const targetBizRow = { id: TARGET_PROFILE_ID, business_name: 'Shiro Meda' };
const coBizRow = { id: CO_PROFILE_ID, business_name: 'Co Artisan Shop' };

function makeClient(overrides: any = {}) {
  const calls: any[] = [];
  const client = {
    calls,
    async query(sql: string, params?: any[]) {
      calls.push({ sql, params });
      const s = sql.toLowerCase();
      if (s.includes('from public.artisan_profiles ap') && s.includes('join public.users')) {
        return { rows: overrides.artisanRow === null ? [] : [overrides.artisanRow ?? targetArtisanRow] };
      }
      if (s.includes('from public.orders o') && s.includes('join public.order_items oi')) {
        return { rows: overrides.orders ?? [orderRow] };
      }
      if (s.includes('from public.payments') && s.includes('group by order_id')) {
        return { rows: overrides.payments ?? [verifiedPaymentRow] };
      }
      if (s.includes('from public.order_items oi') && s.includes('join public.artisan_profiles ap')) {
        return { rows: overrides.artisans ?? [targetArtisanOnOrder, coArtisanOnOrder] };
      }
      if (s.includes('from public.artisan_profiles where id = any')) {
        return { rows: overrides.biz ?? [targetBizRow, coBizRow] };
      }
      if (s.includes('from public.notifications where idempotency_key = any')) {
        return { rows: overrides.keys ?? [] };
      }
      if (s.includes('notify_order_paid_to_artisans')) {
        if (overrides.throwOnNotify) {
          const err: any = new Error('simulated failure');
          throw err;
        }
        const n = overrides.fnReturn ?? 2;
        return { rows: [{ n }] };
      }
      // BEGIN/COMMIT/ROLLBACK/SET/SET_CONFIG
      return { rows: [] };
    },
  };
  return client;
}

function targetKey() {
  return `new_order_received:${ORDER_ID}:${TARGET_PROFILE_ID}`;
}
function coKey() {
  return `new_order_received:${ORDER_ID}:${CO_PROFILE_ID}`;
}

async function main() {
  const m = (await modPromise) as BackfillModule;

  // Basic helper tests.
  const dry = m.parseArgs(['--artisan-profile-id', TARGET_PROFILE_ID]);
  assert.strictEqual(dry.execute, false);
  assert.strictEqual(dry.artisanProfileId, TARGET_PROFILE_ID);

  const exec = m.parseArgs(['--artisan-profile-id', TARGET_PROFILE_ID, '--execute']);
  assert.strictEqual(exec.execute, true);

  const missing = m.parseArgs([]);
  assert.strictEqual(missing.artisanProfileId, null);

  assert.strictEqual(m.validateUuid(TARGET_PROFILE_ID), true);
  assert.strictEqual(m.validateUuid('bad'), false);

  assert.strictEqual(
    m.extractProjectRefFromSupabaseUrl('https://qircypjvbynwukinqyfa.supabase.co'),
    'qircypjvbynwukinqyfa'
  );
  assert.strictEqual(m.extractProjectRefFromSupabaseUrl('x'), null);

  const ok = m.verifyDevelopmentProject({
    supabaseUrl: 'https://qircypjvbynwukinqyfa.supabase.co',
    directUrl: 'postgresql://postgres.qircypjvbynwukinqyfa:pw@h:5432/postgres',
    nodeEnv: 'development',
  });
  assert.strictEqual(ok.ok, true);

  const bad = m.verifyDevelopmentProject({
    supabaseUrl: 'https://other.supabase.co',
    directUrl: 'postgresql://postgres.other:pw@h:5432/postgres',
    nodeEnv: 'development',
  });
  assert.strictEqual(bad.ok, false);

  // 1. Eligible verified successful payment.
  {
    const client = makeClient({ keys: [] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    assert.strictEqual(result.totals.eligible, 1);
    assert.strictEqual(result.totals.targetMissing, 1);
    assert.strictEqual(result.totals.totalExpectedCreated, 2); // target + co missing
    // dry run: no writes
    const sqls = client.calls.map((c: any) => c.sql.toLowerCase());
    assert.ok(!sqls.some((s: string) => s.includes('begin')), 'dry run must not BEGIN');
    assert.ok(!sqls.some((s: string) => s.includes('notify_order_paid_to_artisans')), 'dry run must not call function');
  }

  // 2. Unverified payment excluded.
  {
    const client = makeClient({ payments: [unverifiedPaymentRow], keys: [] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    assert.strictEqual(result.totals.eligible, 0);
    assert.strictEqual(result.totals.skippedNoVerifiedPayment, 1);
  }

  // 3. Failed payment excluded (has_verified false).
  {
    const client = makeClient({ payments: [{ order_id: ORDER_ID, has_verified: false }], keys: [] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    assert.strictEqual(result.totals.eligible, 0);
  }

  // 4. Cancelled order excluded.
  {
    const client = makeClient({ orders: [{ id: ORDER_ID, order_reference: 'ORD-001', order_status: 'cancelled' }], keys: [] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    assert.strictEqual(result.totals.eligible, 0);
    assert.strictEqual(result.totals.skippedCancelled, 1);
  }

  // 5. Order without target artisan products excluded.
  {
    const client = makeClient({ orders: [], keys: [] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    assert.strictEqual(result.totals.eligible, 0);
    assert.strictEqual(result.totals.ordersWithTargetItems, 0);
  }

  // 6. Existing target idempotency key reported as present.
  {
    const client = makeClient({ keys: [{ idempotency_key: targetKey() }] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    const order = result.eligibleOrders[0];
    const target = order.artisans.find((a: any) => a.isTarget);
    assert.strictEqual(target.alreadyExists, true);
    assert.strictEqual(result.totals.targetAlreadyPresent, 1);
    assert.strictEqual(result.totals.targetMissing, 0);
  }

  // 7. Missing target idempotency key reported as missing.
  {
    const client = makeClient({ keys: [] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    const order = result.eligibleOrders[0];
    const target = order.artisans.find((a: any) => a.isTarget);
    assert.strictEqual(target.alreadyExists, false);
    assert.strictEqual(result.totals.targetMissing, 1);
  }

  // 8. Mixed-artisan order reports all distinct recipients.
  {
    const client = makeClient({ keys: [] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    const order = result.eligibleOrders[0];
    assert.strictEqual(order.artisans.length, 2);
    const ids = order.artisans.map((a: any) => a.artisanProfileId).sort();
    assert.deepStrictEqual(ids, [CO_PROFILE_ID, TARGET_PROFILE_ID].sort());
  }

  // 9. Existing co-artisan notification recognized.
  {
    const client = makeClient({ keys: [{ idempotency_key: coKey() }] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    const order = result.eligibleOrders[0];
    const co = order.artisans.find((a: any) => !a.isTarget);
    assert.strictEqual(co.alreadyExists, true);
    assert.strictEqual(result.totals.coArtisanAlreadyPresent, 1);
  }

  // 10. Missing co-artisan notification reported.
  {
    const client = makeClient({ keys: [{ idempotency_key: targetKey() }] }); // target present, co missing
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    const order = result.eligibleOrders[0];
    const co = order.artisans.find((a: any) => !a.isTarget);
    assert.strictEqual(co.alreadyExists, false);
    assert.strictEqual(result.totals.coArtisanMissing, 1);
  }

  // 11. Correct total expected notification count.
  {
    const client = makeClient({ keys: [{ idempotency_key: targetKey() }] }); // target present, co missing => 1
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    assert.strictEqual(result.totals.totalExpectedCreated, 1);
  }

  // 12. Dry run performs no writes (already checked above; repeat with explicit).
  {
    const client = makeClient({ keys: [] });
    await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    const sqls = client.calls.map((c: any) => c.sql.toLowerCase());
    assert.ok(!sqls.some((s: string) => s.includes('begin')));
    assert.ok(!sqls.some((s: string) => s.includes('commit')));
    assert.ok(!sqls.some((s: string) => s.includes('rollback')));
    assert.ok(!sqls.some((s: string) => s.includes('notify_order_paid_to_artisans')));
  }

  // 13. Execute mode uses existing notification function.
  {
    const client = makeClient({ keys: [] });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: true, log: false });
    assert.strictEqual(result.executed.length, 1);
    const sqls = client.calls.map((c: any) => c.sql.toLowerCase());
    assert.ok(sqls.some((s: string) => s.includes('notify_order_paid_to_artisans')));
  }

  // 14. Correct service_role transaction claims.
  {
    const client = makeClient({ keys: [] });
    await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: true, log: false });
    const setLocal = client.calls.find((c: any) => c.sql.toLowerCase().includes('set local role'));
    assert.ok(setLocal, 'SET LOCAL ROLE must be called');
    const setConfig = client.calls.find((c: any) => c.sql.toLowerCase().includes('set_config'));
    assert.ok(setConfig, 'set_config must be called');
    assert.ok(
      JSON.stringify(setConfig.params).includes('service_role'),
      'claims must include service_role'
    );
  }

  // 15 & 16. Per-order rollback on failure; earlier committed orders remain.
  {
    // Two orders; second notify throws.
    const twoOrders = [
      { id: ORDER_ID, order_reference: 'ORD-001', order_status: 'confirmed' },
      { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', order_reference: 'ORD-002', order_status: 'confirmed' },
    ];
    let notifyCount = 0;
    const client: any = {
      calls: [] as any[],
      async query(sql: string, params?: any[]) {
        this.calls.push({ sql, params });
        const s = sql.toLowerCase();
        if (s.includes('from public.artisan_profiles ap') && s.includes('join public.users')) {
          return { rows: [targetArtisanRow] };
        }
        if (s.includes('from public.orders o') && s.includes('join public.order_items oi')) {
          return { rows: twoOrders };
        }
        if (s.includes('from public.payments') && s.includes('group by order_id')) {
          return { rows: twoOrders.map((o) => ({ order_id: o.id, has_verified: true })) };
        }
        if (s.includes('from public.order_items oi') && s.includes('join public.artisan_profiles ap')) {
          return {
            rows: twoOrders.map((o) => ({
              order_id: o.id,
              artisan_profile_id: TARGET_PROFILE_ID,
              user_id: TARGET_USER_ID,
            })),
          };
        }
        if (s.includes('from public.artisan_profiles where id = any')) {
          return { rows: [targetBizRow] };
        }
        if (s.includes('from public.notifications where idempotency_key = any')) {
          return { rows: [] };
        }
        if (s.includes('notify_order_paid_to_artisans')) {
          notifyCount += 1;
          if (notifyCount === 2) throw new Error('boom');
          return { rows: [{ n: 1 }] };
        }
        return { rows: [] };
      },
    };
    let threw = false;
    try {
      await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: true, log: false });
    } catch {
      threw = true;
    }
    assert.ok(threw, 'should throw on second order failure');
    const sqls = client.calls.map((c: any) => c.sql.toLowerCase());
    const beginCount = sqls.filter((s: string) => s === 'begin').length;
    const commitCount = sqls.filter((s: string) => s === 'commit').length;
    const rollbackCount = sqls.filter((s: string) => s === 'rollback').length;
    assert.strictEqual(commitCount, 1, 'first order should commit');
    assert.strictEqual(rollbackCount, 1, 'second order should rollback');
    assert.ok(beginCount >= 2);
  }

  // 17. Rerunning recognizes existing idempotency keys.
  {
    const client = makeClient({
      keys: [{ idempotency_key: targetKey() }, { idempotency_key: coKey() }],
    });
    const result = await m.runBackfill({ client, artisanProfileId: TARGET_PROFILE_ID, execute: false, log: false });
    assert.strictEqual(result.totals.totalExpectedCreated, 0);
    const order = result.eligibleOrders[0];
    for (const a of order.artisans) {
      assert.strictEqual(a.wouldCreate, false);
    }
  }

  // 18. Importing the script does not connect or execute CLI.
  // (Module already imported above without DB side effects.)
  assert.ok(typeof m.runBackfill === 'function');

  // Wrong artisan UUID rejected by runBackfill.
  {
    let threw = false;
    try {
      const client = makeClient({});
      await m.runBackfill({ client, artisanProfileId: 'not-a-uuid', execute: false, log: false });
    } catch {
      threw = true;
    }
    assert.ok(threw, 'invalid UUID must be rejected');
  }

  // Missing development project verification rejected (helper).
  {
    const r = m.verifyDevelopmentProject({
      supabaseUrl: 'https://x.supabase.co',
      directUrl: 'postgresql://postgres.x:pw@h:5432/postgres',
      nodeEnv: 'development',
    });
    assert.strictEqual(r.ok, false);
  }

  console.log('All expanded backfill script tests passed.');
}

main().catch((err) => {
  console.error('Backfill script test failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
