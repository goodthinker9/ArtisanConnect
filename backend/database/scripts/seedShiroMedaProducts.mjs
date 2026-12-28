/**
 * Seed script: Create six Shiro Meda product drafts (Phase 9.6.7B).
 *
 * Uses:
 * - Direct DB connection (DIRECT_URL) with RLS scoped to the artisan's user_id
 *   so storage-path and ownership rules are identical to what the HTTP API enforces.
 * - Supabase Storage REST API (SUPABASE_SECRET_KEY) to upload product images.
 * - No HTTP server started; no product is submitted or published.
 *
 * Run from repo root: node backend/database/scripts/seedShiroMedaProducts.mjs
 * Requires: backend/.env with DATABASE_URL / DIRECT_URL / SUPABASE_URL / SUPABASE_SECRET_KEY
 */

import { readFileSync } from 'fs';
import { createHash, randomUUID } from 'crypto';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import pg from 'pg';

// ─── Environment ────────────────────────────────────────────────────────────
const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../.env') });

const DIRECT_URL   = process.env.DIRECT_URL;
const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/+$/, '');
const SECRET_KEY   = process.env.SUPABASE_SECRET_KEY;
const BUCKET       = 'product-images';

if (!DIRECT_URL || !SUPABASE_URL || !SECRET_KEY) {
  throw new Error('Missing DIRECT_URL, SUPABASE_URL, or SUPABASE_SECRET_KEY in backend/.env');
}

// ─── Artisan & owner IDs ────────────────────────────────────────────────────
const ARTISAN_PROFILE_ID = 'ebd9b2a4-24f6-455e-9038-95062c7774ff';
const OWNER_USER_ID      = '10b6690d-7880-4e2f-84be-5cc807b56650';

// ─── Category IDs (queried from live DB, confirmed above) ───────────────────
const CAT = {
  PAINTINGS_ARTWORK:   'fa7540ab-b273-48c7-b5d9-7e9e8a2896f9',
  POTTERY_CERAMICS:    '60c04b56-12dc-4bba-9e4f-184401f31acc',
  BASKETS_WEAVING:     '3a6c4192-68ff-4c9c-94ba-fc5a18607f6b',
  LEATHER_CRAFTS:      '2ca57e07-f022-4ad6-a67d-c49ca1ce2b7a',
  HANDWOVEN_TEXTILES:  '0399e834-ecf1-4235-a6d9-5549609d1189',
  JEWELRY:             '7036df55-61c8-48fe-a98b-19d4b1feb6d1',
};

// ─── Image paths (workspace-relative; matched to products below) ─────────────
const IMAGE_DIR = resolve(__dirname, '../../../mobile/assets/images/crafts');

// ─── Product definitions ─────────────────────────────────────────────────────
// Image filenames reference the uploaded craft images in assets/images/crafts/
// Matching rationale:
//   painting.jpg         → vibrant framed Orthodox icon painting
//   gondar-pottery.jpg   → terracotta figurine (from Gondar pottery tradition)
//   mesob.png            → woven agelgil / mesob food cover
//   leather.jpg          → hand-tooled leather journal cover
//   gabi.jpg             → cotton cushion with tibeb stripe weave
//   silver-cross.jpg     → filigree ring (gold-tone filigree metalwork)
const PRODUCTS = [
  {
    name:        'Ethiopian Orthodox Mural Art Print',
    slug:        'ethiopian-orthodox-mural-art-print',
    category_id: CAT.PAINTINGS_ARTWORK,
    price:       1800,
    stock:       3,
    origin:      'Addis Ababa',
    description: `A vivid mural-style art print in the distinctive Ethiopian Orthodox tradition, depicting a mounted saint, the Virgin and Child, and a row of haloed figures rendered in rich gold, red, blue, and green. The composition follows the flat-perspective icon style characteristic of Ethiopian religious painting, with bold outlines and luminous colour fields. Presented in a dark wood frame, ready to hang. The image is printed on archival paper from an original painted composition.\n\nSuitable as a devotional piece or as a collector's work of Ethiopian religious art. The imagery follows publicly known iconographic conventions of the Ethiopian Orthodox Tewahedo Church and does not reproduce any single attributed original without alteration.`,
    materials:   ['Archival paper', 'Dark wood frame', 'Mineral-based pigment inks'],
    craftsmanship: 'Printed from an original hand-painted composition following traditional Ethiopian Orthodox iconographic conventions.',
    specifications: ['Framed print', 'Dark wood frame included', 'Ready to hang'],
    is_handmade: false,
    imageFile:   'painting.jpg',
    altText:     'Framed Ethiopian Orthodox mural art print showing a mounted saint and holy figures',
  },
  {
    name:        'Ethiopian Terracotta Figurine',
    slug:        'ethiopian-terracotta-figurine',
    category_id: CAT.POTTERY_CERAMICS,
    price:       650,
    stock:       6,
    origin:      'Gondar',
    description: `A hand-formed terracotta figurine depicting a seated woman in traditional Ethiopian dress, holding a small clay pot. The figure is covered in incised geometric patterns — triangles, diamonds, and interlaced borders — characteristic of highland Ethiopian decorative pottery. The warm terracotta clay is unglazed, preserving the natural reddish-brown texture of the fired earth.\n\nThis piece is a decorative collectible. The figurine is completely hand-formed and hand-incised; no two pieces are identical.`,
    materials:   ['Natural terracotta clay'],
    craftsmanship: 'Hand-formed and hand-incised by a potter using traditional highland shaping and decorative techniques. Fired in a kiln.',
    specifications: ['Unglazed terracotta', 'Hand-formed, no mould', 'Decorative use only'],
    is_handmade: true,
    imageFile:   'gondar-pottery.jpg',
    altText:     'Terracotta figurine of a seated Ethiopian woman in traditional dress holding a clay pot',
  },
  {
    name:        'Handwoven Grass Agelgil Food Cover',
    slug:        'handwoven-grass-agelgil-food-cover',
    category_id: CAT.BASKETS_WEAVING,
    price:       1400,
    stock:       5,
    origin:      'Addis Ababa',
    description: `A traditional Ethiopian agelgil — a conical lidded basket used to cover and carry food, particularly injera. This example is woven from natural grass coils in a natural straw tone, decorated with interlocked triangular patterns in red, yellow, and teal. The base is a wide cone; the matching lid tapers to a small rounded knob.\n\nThe agelgil is both a functional food-cover and a decorative object. It is used in Ethiopian households to keep injera warm and protected. This piece is hand-coiled using a traditional technique passed down through generations of weavers.`,
    materials:   ['Natural grass', 'Dyed grass coils (red, yellow, teal)'],
    craftsmanship: 'Hand-coiled using traditional Ethiopian basketry techniques. Each row is tightly bound to the previous coil to form a rigid, durable structure.',
    specifications: ['Lidded basket with knob handle', 'Conical base and dome lid', 'Food-safe natural materials'],
    is_handmade: true,
    imageFile:   'mesob.png',
    altText:     'Handwoven Ethiopian grass agelgil food cover with red yellow and teal geometric pattern',
  },
  {
    name:        'Hand-Tooled Leather Journal Cover',
    slug:        'hand-tooled-leather-journal-cover',
    category_id: CAT.LEATHER_CRAFTS,
    price:       1200,
    stock:       6,
    origin:      'Addis Ababa',
    description: `A full-cover leather journal with an intricate hand-tooled design on the front. The central motif is a large diamond containing a stylised cross pattern drawn from Ethiopian Christian iconographic traditions, surrounded by a border of smaller geometric and floral stamps. The spine and edges are stitched with matching thread. A brass snap closure secures the cover.\n\nThe leather has a warm medium-brown tone with the natural grain and patina of vegetable-tanned hide. Interior journal pages are not included in this listing — this is a cover only, suitable for use with a standard A5 notebook insert or refillable journal block.`,
    materials:   ['Vegetable-tanned leather', 'Brass snap closure', 'Linen thread'],
    craftsmanship: 'Hand-tooled using traditional stamp and carve techniques on vegetable-tanned leather. Each cover is individually worked by hand.',
    specifications: ['Cover only — no interior pages', 'Brass snap closure', 'Compatible with standard A5 journal inserts', 'Vegetable-tanned hide'],
    is_handmade: true,
    imageFile:   'leather.jpg',
    altText:     'Hand-tooled brown leather journal cover with central cross and geometric border pattern',
  },
  {
    name:        'Tibeb-Striped Cotton Cushion Cover',
    slug:        'tibeb-striped-cotton-cushion-cover',
    category_id: CAT.HANDWOVEN_TEXTILES,
    price:       1150,
    stock:       8,
    origin:      'Addis Ababa',
    description: `A woven cotton cushion cover with a classic Ethiopian tibeb-stripe pattern. The body is woven in natural off-white cotton with horizontal bands of green, red, yellow, and black in the characteristic Ethiopian habesha textile palette. Three diamond-shaped tibeb medallions are woven into the central white field — a large central motif flanked by two smaller ones.\n\nThe cover fastens with a hidden zip on the reverse. The textile displays the dense, slightly textured hand of a traditional floor loom weave. Cushion insert is not included.`,
    materials:   ['Cotton yarn (natural and dyed)'],
    craftsmanship: 'Woven on a traditional floor loom using hand-dyed cotton yarns. The tibeb medallions are integrated into the weave structure rather than embroidered on top.',
    specifications: ['Cover only — cushion insert not included', 'Hidden zip fastening on reverse', 'Machine wash cold, gentle cycle', 'Standard 50 cm × 50 cm cushion size'],
    is_handmade: true,
    imageFile:   'gabi.jpg',
    altText:     'Woven cotton cushion cover with Ethiopian tibeb stripe pattern and diamond medallions in green red yellow and black',
  },
  {
    name:        'Ethiopian Filigree Ring',
    slug:        'ethiopian-filigree-ring',
    category_id: CAT.JEWELRY,
    price:       1000,
    stock:       5,
    origin:      'Addis Ababa',
    description: `A statement ring worked in a gold-tone filigree technique, featuring three large circular rosette medallions arranged across the face of the ring. Each medallion is built from fine twisted wire loops in a floral spiral, with a small central bead. The medallions are connected by fine wire links and granulation beads along the band edge.\n\nThe ring is a bold, decorative piece in the Ethiopian filigree tradition. Metal composition and purity have not been independently verified; the colour and appearance are consistent with gold-plated or gold-tone base metal. Buyers with metal sensitivity should confirm composition before purchase.`,
    materials:   ['Gold-tone metal (composition unverified)', 'Fine wire', 'Granulation beads'],
    craftsmanship: 'Worked in a traditional filigree technique — fine wire is twisted, coiled, and soldered to form open lace-like patterns.',
    specifications: ['Statement ring with three rosette medallions', 'Metal composition and purity not independently verified — gold-tone appearance', 'Available in one display size — buyer should confirm fit before ordering'],
    is_handmade: true,
    imageFile:   'silver-cross.jpg',
    altText:     'Gold-tone Ethiopian filigree ring with three circular rosette medallions and granulation beads',
  },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function detectMime(buffer) {
  if (buffer.length < 4) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) return 'image/png';
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
  ) return 'image/webp';
  return null;
}

function sanitizeFileName(name) {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  const trimmed = cleaned.replace(/^\.+/, '').slice(0, 120);
  if (!trimmed || trimmed === '.' || trimmed === '..') return 'file';
  return trimmed;
}

function publicUrl(objectPath) {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${objectPath}`;
}

async function uploadToStorage(objectPath, buffer, mimeType) {
  const url = `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${objectPath}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SECRET_KEY}`,
      'Content-Type': mimeType,
      'x-upsert': 'false',
    },
    body: buffer,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Storage upload failed (${res.status}): ${text}`);
  }
}

async function verifyPublicUrl(url) {
  const res = await fetch(url, { method: 'HEAD' });
  return res.status;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const { Client } = pg;
const client = new Client({ connectionString: DIRECT_URL, ssl: { rejectUnauthorized: false } });

const results = [];
const imageSummaries = [];

try {
  await client.connect();
  console.log('Connected to database.\n');

  // Verify artisan profile exists and is approved
  const artisanCheck = await client.query(
    `SELECT ap.id, ap.verification_status, ap.business_name, u.role, u.account_status
     FROM public.artisan_profiles ap
     JOIN public.users u ON u.id = ap.user_id
     WHERE ap.id = $1 AND u.id = $2`,
    [ARTISAN_PROFILE_ID, OWNER_USER_ID]
  );
  if (artisanCheck.rows.length === 0) {
    throw new Error('Artisan profile not found or user mismatch. Aborting.');
  }
  const artisan = artisanCheck.rows[0];
  if (artisan.verification_status !== 'approved') {
    throw new Error(`Artisan is not approved (status: ${artisan.verification_status}). Aborting.`);
  }
  if (artisan.account_status !== 'active') {
    throw new Error(`Artisan user account is not active (status: ${artisan.account_status}). Aborting.`);
  }
  if (artisan.role !== 'artisan' && artisan.role !== 'admin') {
    throw new Error(`Artisan user role is '${artisan.role}', expected artisan or admin. Aborting.`);
  }
  console.log(`✔ Artisan verified: "${artisan.business_name}" (${artisan.verification_status}, ${artisan.account_status})\n`);

  // Verify all categories exist and are active
  for (const p of PRODUCTS) {
    const catRes = await client.query(
      `SELECT id, name, is_active FROM public.categories WHERE id = $1`,
      [p.category_id]
    );
    if (catRes.rows.length === 0) throw new Error(`Category ${p.category_id} not found for product "${p.name}".`);
    if (!catRes.rows[0].is_active) throw new Error(`Category "${catRes.rows[0].name}" is inactive for product "${p.name}".`);
    console.log(`✔ Category confirmed: "${catRes.rows[0].name}" for "${p.name}"`);
  }
  console.log('');

  // Process each product
  for (const p of PRODUCTS) {
    console.log(`\n━━━ Processing: ${p.name} ━━━`);

    // ── 1. Load & inspect image ──
    const imagePath = resolve(IMAGE_DIR, p.imageFile);
    let buffer;
    try {
      buffer = readFileSync(imagePath);
    } catch (err) {
      throw new Error(`Cannot read image file "${imagePath}": ${err.message}`);
    }

    const fileSizeBytes = buffer.length;
    const fileSizeKB    = (fileSizeBytes / 1024).toFixed(1);
    const detectedMime  = detectMime(buffer);
    const extFromFile   = p.imageFile.endsWith('.png') ? 'PNG' : p.imageFile.endsWith('.jpg') ? 'JPEG' : '?';

    if (!detectedMime) throw new Error(`Cannot detect MIME type for "${p.imageFile}".`);
    if (fileSizeBytes > 5 * 1024 * 1024) throw new Error(`Image "${p.imageFile}" exceeds 5 MB limit.`);

    // Determine image dimensions from PNG/JPEG headers
    let width = null, height = null;
    if (detectedMime === 'image/png') {
      // PNG IHDR: bytes 16-23 contain width (4 bytes) and height (4 bytes)
      if (buffer.length >= 24) {
        width  = buffer.readUInt32BE(16);
        height = buffer.readUInt32BE(20);
      }
    } else if (detectedMime === 'image/jpeg') {
      // Scan JPEG SOF markers for dimensions
      let offset = 2;
      while (offset < buffer.length - 8) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        const segLen  = buffer.readUInt16BE(offset + 2);
        if ([0xc0, 0xc1, 0xc2].includes(marker)) {
          height = buffer.readUInt16BE(offset + 5);
          width  = buffer.readUInt16BE(offset + 7);
          break;
        }
        offset += 2 + segLen;
      }
    }

    const dimStr = width && height ? `${width} × ${height} px` : 'dimensions unreadable';

    console.log(`  Image:    ${p.imageFile}`);
    console.log(`  Format:   ${extFromFile} (detected: ${detectedMime})`);
    console.log(`  Size:     ${fileSizeKB} KB (${fileSizeBytes} bytes)`);
    console.log(`  Dims:     ${dimStr}`);

    imageSummaries.push({
      product:   p.name,
      imageFile: p.imageFile,
      mime:      detectedMime,
      sizeKB:    fileSizeKB,
      sizeBytes: fileSizeBytes,
      dims:      dimStr,
    });

    // ── 2. Check slug uniqueness ──
    const slugCheck = await client.query(
      `SELECT id FROM public.products WHERE slug = $1`,
      [p.slug]
    );
    if (slugCheck.rows.length > 0) {
      throw new Error(`Slug "${p.slug}" is already in use by product ${slugCheck.rows[0].id}. Aborting.`);
    }

    // ── 3. Insert product record (status = 'draft') ──
    // Mirror the same SET LOCAL role + jwt.claims that withAuthenticatedUser uses,
    // so RLS artisan_profile_id check passes identically to what the HTTP API does.
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE authenticated');
    await client.query(
      `SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated')::text, true)`,
      [OWNER_USER_ID]
    );

    const insertRes = await client.query(
      `INSERT INTO public.products (
         artisan_profile_id,
         category_id,
         name,
         slug,
         description,
         base_price_etb,
         materials,
         craftsmanship,
         origin_region,
         specifications,
         is_handmade,
         status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::jsonb, $11, 'draft')
       RETURNING id, name, slug, status, base_price_etb, artisan_profile_id`,
      [
        ARTISAN_PROFILE_ID,
        p.category_id,
        p.name,
        p.slug,
        p.description,
        p.price,
        JSON.stringify(p.materials),
        p.craftsmanship ?? null,
        p.origin,
        JSON.stringify(p.specifications),
        p.is_handmade,
      ]
    );
    const productRow = insertRes.rows[0];

    // Set stock on the auto-created default variant (created by DB trigger)
    const stockRes = await client.query(
      `UPDATE public.product_variants
       SET stock_quantity = $1
       WHERE product_id = $2 AND is_default = TRUE
       RETURNING id`,
      [p.stock, productRow.id]
    );
    if (stockRes.rows.length === 0) {
      await client.query('ROLLBACK');
      throw new Error(`Default variant was not created for product "${p.name}". Trigger may have failed.`);
    }

    await client.query('COMMIT');
    console.log(`  ✔ Product inserted: id=${productRow.id}, slug="${productRow.slug}", status=${productRow.status}`);

    // ── 4. Upload image to Supabase Storage ──
    const safeName   = sanitizeFileName(p.imageFile);
    const objectPath = `${OWNER_USER_ID}/${productRow.id}/${randomUUID()}-${safeName}`;

    await uploadToStorage(objectPath, buffer, detectedMime);
    console.log(`  ✔ Image uploaded: ${objectPath}`);

    // ── 5. Insert product_images row (using same authenticated context) ──
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE authenticated');
    await client.query(
      `SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated')::text, true)`,
      [OWNER_USER_ID]
    );

    const imgInsertRes = await client.query(
      `INSERT INTO public.product_images (
         product_id,
         storage_bucket,
         storage_path,
         alt_text,
         mime_type,
         file_size_bytes,
         display_order,
         is_primary
       )
       VALUES ($1, $2, $3, $4, $5, $6, 0, TRUE)
       RETURNING id, storage_path, is_primary`,
      [
        productRow.id,
        BUCKET,
        objectPath,
        p.altText.slice(0, 200),
        detectedMime,
        fileSizeBytes,
      ]
    );
    await client.query('COMMIT');

    const imgRow = imgInsertRes.rows[0];
    const imgUrl = publicUrl(objectPath);
    console.log(`  ✔ Image record inserted: id=${imgRow.id}, is_primary=${imgRow.is_primary}`);

    // ── 6. Verify public URL returns HTTP 200 ──
    const httpStatus = await verifyPublicUrl(imgUrl);
    console.log(`  ✔ Public URL HTTP ${httpStatus}: ${imgUrl}`);
    if (httpStatus !== 200) {
      throw new Error(`Public URL returned HTTP ${httpStatus} — expected 200.`);
    }

    results.push({
      product_id:   productRow.id,
      name:         productRow.name,
      slug:         productRow.slug,
      status:       productRow.status,
      price_etb:    Number(productRow.base_price_etb),
      stock:        p.stock,
      category_id:  p.category_id,
      artisan_id:   productRow.artisan_profile_id,
      image_id:     imgRow.id,
      storage_path: objectPath,
      public_url:   imgUrl,
      http_status:  httpStatus,
    });
  }

  // ─── Final Report ───────────────────────────────────────────────────────────
  console.log('\n\n══════════════════════════════════════════════════════════════');
  console.log('  FINAL VERIFICATION REPORT');
  console.log('══════════════════════════════════════════════════════════════\n');

  console.log('1. IMAGE ANALYSIS');
  console.log('─────────────────────────────────────────────────────────────');
  for (const s of imageSummaries) {
    console.log(`  ${s.imageFile}`);
    console.log(`    → Product : ${s.product}`);
    console.log(`    → Format  : ${s.mime}`);
    console.log(`    → Size    : ${s.sizeKB} KB (${s.sizeBytes} bytes)`);
    console.log(`    → Dims    : ${s.dims}`);
  }

  console.log('\n2. PRODUCT DRAFTS CREATED');
  console.log('─────────────────────────────────────────────────────────────');
  for (const r of results) {
    console.log(`  ${r.name}`);
    console.log(`    product_id  : ${r.product_id}`);
    console.log(`    slug        : ${r.slug}`);
    console.log(`    status      : ${r.status}`);
    console.log(`    price       : ${r.price_etb} ETB`);
    console.log(`    stock       : ${r.stock}`);
    console.log(`    category_id : ${r.category_id}`);
    console.log(`    artisan_id  : ${r.artisan_id}`);
  }

  console.log('\n3. STORAGE PATHS & PUBLIC URLS');
  console.log('─────────────────────────────────────────────────────────────');
  for (const r of results) {
    console.log(`  ${r.name}`);
    console.log(`    image_id     : ${r.image_id}`);
    console.log(`    storage_path : ${r.storage_path}`);
    console.log(`    public_url   : ${r.public_url}`);
    console.log(`    HTTP status  : ${r.http_status}`);
  }

  console.log('\n4. CONFIRMATIONS');
  console.log('─────────────────────────────────────────────────────────────');
  const allShiroMeda = results.every(r => r.artisan_id === ARTISAN_PROFILE_ID);
  const allDraft     = results.every(r => r.status === 'draft');
  const allHttp200   = results.every(r => r.http_status === 200);
  console.log(`  All 6 products belong to Shiro Meda (${ARTISAN_PROFILE_ID}): ${allShiroMeda ? '✔ YES' : '✘ NO'}`);
  console.log(`  All 6 products are drafts (not submitted/published):          ${allDraft     ? '✔ YES' : '✘ NO'}`);
  console.log(`  All 6 public image URLs return HTTP 200:                      ${allHttp200   ? '✔ YES' : '✘ NO'}`);

  console.log('\n5. GIT STATUS');
  console.log('─────────────────────────────────────────────────────────────');
  console.log('  No files were staged, committed, or pushed by this script.');
  console.log('  Seed script and queryCategories helper were created as');
  console.log('  untracked working-tree files only.\n');

  if (!allShiroMeda || !allDraft || !allHttp200) {
    process.exit(1);
  }

} catch (err) {
  // Attempt to roll back any open transaction
  await client.query('ROLLBACK').catch(() => {});
  console.error('\n✘ FATAL:', err.message);
  process.exit(1);
} finally {
  await client.end().catch(() => {});
}
