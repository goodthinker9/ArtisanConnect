import crypto from 'crypto';

import { env } from '../config/env';

export interface CreatedAuthUser {
  id: string;
  email: string;
  password: string;
  accessToken: string;
}

export async function createAndSignInSupabaseUser(
  email: string,
  fullName: string
): Promise<CreatedAuthUser> {
  const password = `TestPass!${crypto.randomBytes(8).toString('hex')}`;

  const createResp = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: env.SUPABASE_SECRET_KEY,
      'User-Agent': 'ArtisanConnect-API-Test/1.0',
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role: 'admin',
      },
    }),
  });

  if (!createResp.ok) {
    const errText = await createResp.text();
    throw new Error(`Failed to create Supabase test user (${createResp.status}): ${errText}`);
  }

  const created = (await createResp.json()) as { id: string };

  const tokenResp = await fetch(
    `${env.SUPABASE_URL}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        'User-Agent': 'ArtisanConnect-API-Test/1.0',
      },
      body: JSON.stringify({ email, password }),
    }
  );

  if (!tokenResp.ok) {
    const errText = await tokenResp.text();
    throw new Error(`Failed to sign in Supabase test user (${tokenResp.status}): ${errText}`);
  }

  const tokenData = (await tokenResp.json()) as { access_token: string };
  return {
    id: created.id,
    email,
    password,
    accessToken: tokenData.access_token,
  };
}

export async function deleteSupabaseUser(userId: string): Promise<void> {
  await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
    method: 'DELETE',
    headers: {
      apikey: env.SUPABASE_SECRET_KEY,
      'User-Agent': 'ArtisanConnect-API-Test/1.0',
    },
  }).catch(() => {});
}

export async function apiRequest(
  baseUrl: string,
  method: string,
  path: string,
  options?: { token?: string; body?: unknown }
): Promise<{ status: number; json: Record<string, any> }> {
  const headers: Record<string, string> = {};
  if (options?.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const resp = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await resp.json()) as Record<string, any>;
  return { status: resp.status, json };
}
