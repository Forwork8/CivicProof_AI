/**
 * Supabase browser client (Phase 3). Server-only values (service-role key,
 * database passwords) NEVER appear here — only the publishable key, and the
 * client is usable only with RLS + database permissions correctly configured.
 *
 * When Supabase is not configured, every export returns null / false and the
 * UI displays an honest "not configured" state — no mock client, no fake
 * login, no invented case history.
 */
import { reviewConfigReady } from './public-config.mjs';
import { createBrowserClient } from '@supabase/ssr';

const URL = () => process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const PUBLISHABLE_KEY = () => process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';

export function isSupabaseConfigured(): boolean {
  return reviewConfigReady(URL(),PUBLISHABLE_KEY(),process.env.NEXT_PUBLIC_REVIEW_WORKFLOW_ENABLED);
}

export type SupabaseBrowserClient = ReturnType<typeof createBrowserClient>;

let cached: SupabaseBrowserClient | null = null;

export function getSupabaseBrowserClient(): SupabaseBrowserClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cached) {
    cached = createBrowserClient(URL(), PUBLISHABLE_KEY());
  }
  return cached;
}
