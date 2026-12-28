import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../.env') });

const { Client } = pg;
const c = new Client({
  connectionString: process.env.DIRECT_URL,
  ssl: { rejectUnauthorized: false },
});

await c.connect();

const catRes = await c.query(
  "SELECT id, name, slug, is_active FROM public.categories ORDER BY display_order, name"
);
console.log('CATEGORIES:', JSON.stringify(catRes.rows, null, 2));

const artisanRes = await c.query(
  "SELECT ap.id as artisan_id, ap.verification_status, ap.business_name, u.id as user_id, u.role, u.account_status FROM public.artisan_profiles ap JOIN public.users u ON u.id = ap.user_id WHERE ap.id = 'ebd9b2a4-24f6-455e-9038-95062c7774ff'"
);
console.log('ARTISAN:', JSON.stringify(artisanRes.rows, null, 2));

await c.end();
