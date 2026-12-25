/**
 * Supabase server client (Phase 3). Server-only: never import from client
 * components. Uses the publishable key with cookie-based sessions through
 * @supabase/ssr — RLS remains the authorization boundary; the service-role
 * key is NOT used here and must stay isolated to justified privileged
 * operations (it bypasses RLS by design).
 *
 * When Supabase is not configured every export reports unconfigured/null —
 * protected routes stay protected and the public demo continues without
 * persistence (honest disabled state, Phase 3.1).
 */
import { cookies } from 'next/headers';
import { reviewConfigReady } from './public-config.mjs';
import { createServerClient } from '@supabase/ssr';

const URL = () => process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const PUBLISHABLE_KEY = () => process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';

export function supabaseConfigured(): boolean {
  return reviewConfigReady(URL(),PUBLISHABLE_KEY(),process.env.NEXT_PUBLIC_REVIEW_WORKFLOW_ENABLED);
}

// The @supabase/ssr generic surface is intentionally loose here; the client
// is used only through its typed methods in this codebase.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SupabaseServerClient = ReturnType<typeof createServerClient<any, any>>;

export async function getSupabaseServerClient(): Promise<SupabaseServerClient | null> {
  if (!supabaseConfigured()) return null;
  const cookieStore = await cookies();
  return createServerClient(URL(), PUBLISHABLE_KEY(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component render: middleware owns refresh.
        }
      },
    },
  });
}

/**
 * Verified server-side identity. NEVER trust client-supplied user fields.
 * Returns null when unauthenticated or unconfigured.
 */
export async function getAuthUser(): Promise<{ id: string; email: string | null } | null> {
  const supabase = await getSupabaseServerClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) return null;
    return { id: data.user.id, email: data.user.email ?? null };
  } catch {
    // Backend outage must fail closed, never fabricate an authenticated user.
    return null;
  }
}
