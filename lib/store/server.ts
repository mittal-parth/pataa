/** Chooses the Supabase credentials appropriate to each server-side caller. */
import "server-only";
import { createClient } from "@supabase/supabase-js";
import { cache } from "react";
import { getAuthClient } from "@/lib/auth";
import { SupabaseStore } from "./supabase";
import type { StoreDatabase } from "./types";

/** Uses the Owner session so dashboard operations are constrained by RLS. */
export const getDashboardStore = cache(async function getDashboardStore() {
  const client = await getAuthClient(false);
  if (!client) throw new Error("Supabase dashboard credentials are not configured");
  return new SupabaseStore(client);
});

let agentStore: SupabaseStore | undefined;

/** Opens the privileged store only from server-side agent and webhook code after authentication. */
export function getAgentStore() {
  if (agentStore) return agentStore;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Supabase agent credentials are not configured");
  return agentStore = new SupabaseStore(createClient<StoreDatabase>(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  }));
}
