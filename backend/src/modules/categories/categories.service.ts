import { withAnonymousUser, withAuthenticatedUser } from '../../config/db';
import { AppError } from '../../utils/errors';
import {
  AdminCategoriesQuery,
  CreateCategoryInput,
  PublicCategoriesQuery,
  slugifyCategoryName,
  UpdateCategoryInput,
} from './categories.schemas';

export interface CategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon_name: string | null;
  display_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PaginatedCategoriesResult {
  categories: CategoryRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

const CATEGORY_COLUMNS = `id, slug, name, description, icon_name, display_order, is_active, created_at, updated_at`;

export async function listPublicCategories(
  query: PublicCategoriesQuery
): Promise<PaginatedCategoriesResult> {
  const offset = (query.page - 1) * query.limit;

  return withAnonymousUser(async (client) => {
    const countRes = await client.query<{ total: string }>(
      `SELECT count(*)::text AS total
       FROM public.categories
       WHERE is_active = TRUE`
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const rowsRes = await client.query<CategoryRecord>(
      `SELECT ${CATEGORY_COLUMNS}
       FROM public.categories
       WHERE is_active = TRUE
       ORDER BY display_order ASC, name ASC, id ASC
       LIMIT $1 OFFSET $2`,
      [query.limit, offset]
    );

    return {
      categories: rowsRes.rows,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  });
}

export async function getPublicCategoryById(categoryId: string): Promise<CategoryRecord> {
  const category = await withAnonymousUser(async (client) => {
    const res = await client.query<CategoryRecord>(
      `SELECT ${CATEGORY_COLUMNS}
       FROM public.categories
       WHERE id = $1 AND is_active = TRUE`,
      [categoryId]
    );
    return res.rows[0] ?? null;
  });

  if (!category) {
    throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found.');
  }

  return category;
}

export async function listAdminCategories(
  adminUserId: string,
  query: AdminCategoriesQuery
): Promise<PaginatedCategoriesResult> {
  const offset = (query.page - 1) * query.limit;

  return withAuthenticatedUser(adminUserId, async (client) => {
    const whereClause =
      query.is_active !== undefined ? 'WHERE is_active = $1' : '';
    const countParams = query.is_active !== undefined ? [query.is_active] : [];

    const countRes = await client.query<{ total: string }>(
      `SELECT count(*)::text AS total
       FROM public.categories
       ${whereClause}`,
      countParams
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const rowsRes =
      query.is_active !== undefined
        ? await client.query<CategoryRecord>(
            `SELECT ${CATEGORY_COLUMNS}
             FROM public.categories
             WHERE is_active = $1
             ORDER BY display_order ASC, name ASC, id ASC
             LIMIT $2 OFFSET $3`,
            [query.is_active, query.limit, offset]
          )
        : await client.query<CategoryRecord>(
            `SELECT ${CATEGORY_COLUMNS}
             FROM public.categories
             ORDER BY display_order ASC, name ASC, id ASC
             LIMIT $1 OFFSET $2`,
            [query.limit, offset]
          );

    return {
      categories: rowsRes.rows,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        total_pages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  });
}

export async function createAdminCategory(
  adminUserId: string,
  input: CreateCategoryInput
): Promise<CategoryRecord> {
  const resolvedSlug = input.slug ?? slugifyCategoryName(input.name);
  if (resolvedSlug.length < 2) {
    throw new AppError(
      400,
      'INVALID_SLUG',
      'Category slug must contain at least 2 alphanumeric characters.'
    );
  }

  return withAuthenticatedUser(adminUserId, async (client) => {
    const dupCheck = await client.query<{ id: string }>(
      `SELECT id
       FROM public.categories
       WHERE lower(name) = lower($1) OR lower(slug) = lower($2)
       LIMIT 1`,
      [input.name, resolvedSlug]
    );
    if (dupCheck.rows.length > 0) {
      throw new AppError(
        409,
        'CATEGORY_ALREADY_EXISTS',
        'A category with this name or slug already exists.'
      );
    }

    const res = await client.query<CategoryRecord>(
      `INSERT INTO public.categories (
         slug,
         name,
         description,
         icon_name,
         display_order,
         is_active
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${CATEGORY_COLUMNS}`,
      [
        resolvedSlug,
        input.name,
        input.description ?? null,
        input.icon_name ?? null,
        input.display_order,
        input.is_active,
      ]
    );

    return res.rows[0];
  });
}

export async function updateAdminCategory(
  adminUserId: string,
  categoryId: string,
  input: UpdateCategoryInput
): Promise<CategoryRecord> {
  const updated = await withAuthenticatedUser(adminUserId, async (client) => {
    const existingRes = await client.query<CategoryRecord>(
      `SELECT ${CATEGORY_COLUMNS}
       FROM public.categories
       WHERE id = $1`,
      [categoryId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      return null;
    }

    if (input.name !== undefined || input.slug !== undefined) {
      const candidateName = input.name ?? existing.name;
      const candidateSlug = input.slug ?? existing.slug;
      const dupCheck = await client.query<{ id: string }>(
        `SELECT id
         FROM public.categories
         WHERE id <> $1
           AND (lower(name) = lower($2) OR lower(slug) = lower($3))
         LIMIT 1`,
        [categoryId, candidateName, candidateSlug]
      );
      if (dupCheck.rows.length > 0) {
        throw new AppError(
          409,
          'CATEGORY_ALREADY_EXISTS',
          'Another category with this name or slug already exists.'
        );
      }
    }

    const setClauses: string[] = [];
    const values: unknown[] = [];

    const assign = (col: string, val: unknown) => {
      values.push(val);
      setClauses.push(`${col} = $${values.length}`);
    };

    if (input.name !== undefined) assign('name', input.name);
    if (input.slug !== undefined) assign('slug', input.slug);
    if (input.description !== undefined) assign('description', input.description);
    if (input.icon_name !== undefined) assign('icon_name', input.icon_name);
    if (input.display_order !== undefined) assign('display_order', input.display_order);
    if (input.is_active !== undefined) assign('is_active', input.is_active);

    values.push(categoryId);
    const idParam = `$${values.length}`;

    const res = await client.query<CategoryRecord>(
      `UPDATE public.categories
       SET ${setClauses.join(', ')}
       WHERE id = ${idParam}
       RETURNING ${CATEGORY_COLUMNS}`,
      values
    );

    return res.rows[0] ?? null;
  });

  if (!updated) {
    throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found.');
  }

  return updated;
}

export async function deactivateAdminCategory(
  adminUserId: string,
  categoryId: string
): Promise<CategoryRecord> {
  const deactivated = await withAuthenticatedUser(adminUserId, async (client) => {
    const res = await client.query<CategoryRecord>(
      `UPDATE public.categories
       SET is_active = FALSE
       WHERE id = $1
       RETURNING ${CATEGORY_COLUMNS}`,
      [categoryId]
    );
    return res.rows[0] ?? null;
  });

  if (!deactivated) {
    throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found.');
  }

  return deactivated;
}
