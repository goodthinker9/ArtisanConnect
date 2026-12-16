import { createDirectClient, createRuntimePool } from './dbClient';

async function inspectDatabase(): Promise<void> {
  const directClient = createDirectClient();
  const runtimePool = createRuntimePool();

  try {
    await directClient.connect();
    const versionRes = await directClient.query<{ version: string; current_user: string }>(
      'SELECT version(), current_user'
    );
    console.log('DIRECT_URL connected:', versionRes.rows[0]?.current_user);
    console.log('PostgreSQL:', versionRes.rows[0]?.version.split(',')[0]);

    const poolRes = await runtimePool.query<{ ok: number }>('SELECT 1 AS ok');
    console.log('DATABASE_URL (pgbouncer 6543) connected:', poolRes.rows[0]?.ok === 1);

    const publicTables = await directClient.query<{ tablename: string }>(
      `SELECT tablename
       FROM pg_tables
       WHERE schemaname = 'public'
       ORDER BY tablename`
    );
    console.log(
      'Existing public tables:',
      publicTables.rows.length > 0
        ? publicTables.rows.map((r) => r.tablename).join(', ')
        : '(none)'
    );

    const buckets = await directClient.query<{ id: string; public: boolean }>(
      `SELECT id, public FROM storage.buckets ORDER BY id`
    );
    console.log(
      'Existing storage buckets:',
      buckets.rows.length > 0
        ? buckets.rows.map((b) => `${b.id}(public=${b.public})`).join(', ')
        : '(none)'
    );

    const authCount = await directClient.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM auth.users`
    );
    console.log('Existing auth.users count:', authCount.rows[0]?.cnt);

    const extensions = await directClient.query<{ extname: string; extversion: string }>(
      `SELECT extname, extversion FROM pg_extension ORDER BY extname`
    );
    console.log(
      'Installed extensions:',
      extensions.rows.map((e) => `${e.extname}@${e.extversion}`).join(', ')
    );

    const grants = await directClient.query<{ grantee: string; cnt: string }>(
      `SELECT grantee, count(*)::text AS cnt
       FROM information_schema.role_table_grants
       WHERE table_schema = 'public'
         AND grantee IN ('anon', 'authenticated', 'service_role')
       GROUP BY grantee
       ORDER BY grantee`
    );
    console.log(
      'Role table grants in public:',
      grants.rows.length > 0
        ? grants.rows.map((g) => `${g.grantee}=${g.cnt}`).join(', ')
        : '(none)'
    );
  } finally {
    await directClient.end().catch(() => {});
    await runtimePool.end().catch(() => {});
  }
}

inspectDatabase().catch((err) => {
  console.error('Database inspection failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
