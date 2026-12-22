import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || '';
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  '';

function isServiceRoleKey(key) {
  if (!key) return false;
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')));
    return payload?.role === 'service_role';
  } catch {
    return false;
  }
}

export const isUnsafeSupabaseKey = isServiceRoleKey(supabaseAnonKey);

const isValidSupabaseUrl =
  /^https?:\/\/.+/i.test(supabaseUrl) &&
  !supabaseUrl.includes('your-project-ref') &&
  !supabaseUrl.includes('YOUR_PROJECT_REF');

const isValidAnonKey =
  Boolean(supabaseAnonKey) &&
  !supabaseAnonKey.includes('your-public-anon-key') &&
  !supabaseAnonKey.includes('your-publishable-key') &&
  !supabaseAnonKey.includes('YOUR_PUBLIC_ANON_KEY') &&
  !isUnsafeSupabaseKey;

export const isSupabaseConfigured = isValidSupabaseUrl && isValidAnonKey;

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        storage: typeof window !== 'undefined' ? window.localStorage : undefined,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() || '';
export const isTurnstileConfigured =
  Boolean(TURNSTILE_SITE_KEY) && !TURNSTILE_SITE_KEY.includes('your-turnstile-site-key');

export const isDemoEnabled = import.meta.env.VITE_ENABLE_DEMO === 'true';

export const isProductionConfigurationError = !isSupabaseConfigured && !isDemoEnabled;
