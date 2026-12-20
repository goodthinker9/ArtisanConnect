function isPlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower.includes('your-project-ref') ||
    lower.includes('your-supabase-publishable-key') ||
    lower.includes('<project-ref>')
  );
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const rawSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawSupabaseKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
const rawApiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').trim();

const missing: string[] = [];
const errors: string[] = [];

if (!rawSupabaseUrl || isPlaceholder(rawSupabaseUrl)) {
  missing.push('VITE_SUPABASE_URL');
} else if (!isValidHttpUrl(rawSupabaseUrl)) {
  errors.push('VITE_SUPABASE_URL must be a valid http(s) URL.');
}

if (!rawSupabaseKey || isPlaceholder(rawSupabaseKey)) {
  missing.push('VITE_SUPABASE_PUBLISHABLE_KEY');
}

if (!rawApiBaseUrl) {
  missing.push('VITE_API_BASE_URL');
} else if (!isValidHttpUrl(rawApiBaseUrl)) {
  errors.push('VITE_API_BASE_URL must be a valid http(s) URL.');
}

export const missingEnvVars: readonly string[] = missing;
export const envConfigErrors: readonly string[] = errors;
export const isEnvConfigured = missing.length === 0 && errors.length === 0;

export const env = {
  supabaseUrl: rawSupabaseUrl.replace(/\/+$/, ''),
  supabasePublishableKey: rawSupabaseKey,
  apiBaseUrl: rawApiBaseUrl.replace(/\/+$/, ''),
} as const;
