/** Creates per-request Supabase clients and reads the current Owner's verified identity. */
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import type { StoreDatabase } from "@/lib/store/types";

/** Creates an Auth client that persists its session through the supplied cookie store. */
export function createAuthClient(cookieMethods: CookieMethodsServer) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return;
  return createServerClient<StoreDatabase>(url, key, {
    cookies: cookieMethods,
    cookieOptions: { httpOnly: true },
  });
}

/** Opens the cookie-backed session, with Proxy owning refresh for read-only callers. */
export async function getAuthClient(writeCookies = true) {
  const cookieStore = await cookies();
  return createAuthClient({
    getAll: () => cookieStore.getAll(),
    setAll: (values) => {
      if (writeCookies) {
        for (const { name, value, options } of values) cookieStore.set(name, value, options);
      }
    },
  });
}

/** Returns the verified Owner identity after Proxy refreshes the session. */
export const getOwnerId = cache(async function getOwnerId() {
  const cookieStore = await cookies();
  const auth = createAuthClient({
    getAll: () => cookieStore.getAll(),
    setAll: () => {},
  });
  const result = await auth?.auth.getClaims();
  return result?.data?.claims.sub;
});
