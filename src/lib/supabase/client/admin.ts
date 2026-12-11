import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { Database } from "../../database.types";
import { getSupabaseUrl } from "../env";
import { getSupabaseSecretKey } from "../env.server";

let _adminClient: SupabaseClient<Database> | null = null;

function getSupabaseAdmin(): SupabaseClient<Database> {
  if (_adminClient) return _adminClient;
  _adminClient = createClient<Database>(getSupabaseUrl(), getSupabaseSecretKey(), {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return _adminClient;
}

// Admin client with the secret key (bypasses RLS) - for server-side operations only (lazy so build does not require env)
export const supabaseAdmin = new Proxy({} as SupabaseClient<Database>, {
  get(_, prop) {
    return getSupabaseAdmin()[prop as keyof SupabaseClient<Database>];
  },
});
