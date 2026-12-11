/**
 * Supabase server-only config. Never import this from client components.
 *
 * Supabase is replacing the legacy `service_role` key with the secret key (`sb_secret_…`).
 * The legacy variable stays as a fallback until every environment has the new one.
 */

export function getSupabaseSecretKey(): string {
  const key =
    process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key) {
    throw new Error("Missing env.SUPABASE_SECRET_KEY (or legacy SUPABASE_SERVICE_ROLE_KEY)");
  }
  return key;
}
