/**
 * Supabase public config, safe for browser and server.
 *
 * Supabase is replacing the legacy `anon` key with the publishable key (`sb_publishable_…`).
 * The legacy variable stays as a fallback until every environment has the new one
 * (see docs/Supabase-migration/SUPABASE-NEW-API-KEYS-DEVICEDOCK.md).
 *
 * NEXT_PUBLIC_* variables must be referenced literally: Next.js only inlines them into the
 * browser bundle when written as `process.env.NEXT_PUBLIC_X`.
 */

export function getSupabaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url?.trim()) {
    throw new Error("Missing env.NEXT_PUBLIC_SUPABASE_URL");
  }
  return url;
}

export function getSupabasePublishableKey(): string {
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!key) {
    throw new Error(
      "Missing env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or legacy NEXT_PUBLIC_SUPABASE_ANON_KEY)",
    );
  }
  return key;
}
