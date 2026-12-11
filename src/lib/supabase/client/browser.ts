import { createBrowserClient } from "@supabase/ssr";
import { Database } from "../../database.types";
import { getSupabasePublishableKey, getSupabaseUrl } from "../env";

export const supabase = createBrowserClient<Database>(
  getSupabaseUrl(),
  getSupabasePublishableKey(),
);
