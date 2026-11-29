/** Creates per-request Supabase clients and reads the current Owner's verified identity. */
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { cookies } from "next/headers";

/** Creates an Auth client that persists its session through the supplied cookie store. */
export function createAuthClient(cookieMethods: CookieMethodsServer) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return;
  return createServerClient(url, key, {
    cookies: cookieMethods,
    cookieOptions: { httpOnly: true },
  });
}

/** Opens the cookie-backed session for a Server Action or Route Handler. */
export async function getAuthClient() {
  const cookieStore = await cookies();
  return createAuthClient({
    getAll: () => cookieStore.getAll(),
    setAll: (values) => {
      for (const { name, value, options } of values) cookieStore.set(name, value, options);
    },
  });
}

/** Returns the verified Owner identity after Proxy refreshes the session. */
export async function getOwnerId() {
  const cookieStore = await cookies();
  const auth = createAuthClient({
    getAll: () => cookieStore.getAll(),
    setAll: () => {},
  });
  const result = await auth?.auth.getClaims();
  return result?.data?.claims.sub;
}
