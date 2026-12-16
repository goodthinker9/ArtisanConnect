import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { createDirectClient } from './dbClient';

const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

async function runMigrations(): Promise<void> {
  const client = createDirectClient();
  await client.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
      );
    `);

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    if (files.length === 0) {
      console.log('No SQL migration files found.');
      return;
    }

    const appliedRes = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM public.schema_migrations'
    );
    const appliedMap = new Map(appliedRes.rows.map((r) => [r.version, r.checksum]));

    let appliedCount = 0;

    for (const file of files) {
      const fullPath = path.join(MIGRATIONS_DIR, file);
      const sql = fs.readFileSync(fullPath, 'utf8');
      const checksum = sha256(sql);
      const existingChecksum = appliedMap.get(file);

      if (existingChecksum) {
        if (existingChecksum !== checksum) {
          throw new Error(
            `Checksum mismatch for already-applied migration ${file}. Refusing to overwrite migration history.`
          );
        }
        console.log(`[skip] ${file} (already applied)`);
        continue;
      }

      console.log(`[apply] ${file}...`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO public.schema_migrations (version, checksum) VALUES ($1, $2)',
          [file, checksum]
        );
        await client.query('COMMIT');
        appliedCount += 1;
        console.log(`[ok] ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(
          `Migration ${file} failed and was rolled back: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }

    console.log(`Migration run complete. Applied ${appliedCount} new migration(s).`);
  } finally {
    await client.end().catch(() => {});
  }
}

runMigrations().catch((err) => {
  console.error('Migration error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
