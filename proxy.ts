import { NextResponse, type NextRequest } from "next/server";
import { createAuthClient } from "@/lib/auth";

/** Refreshes expired Auth cookies before the dashboard reads the session. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const auth = createAuthClient({
    getAll: () => request.cookies.getAll(),
    setAll: (cookies, headers) => {
      for (const { name, value } of cookies) request.cookies.set(name, value);
      const refreshed = NextResponse.next({ request });
      for (const cookie of response.cookies.getAll()) refreshed.cookies.set(cookie);
      for (const { name, value, options } of cookies) refreshed.cookies.set(name, value, options);
      for (const header of ["cache-control", "expires", "pragma"]) {
        const value = headers[header] ?? response.headers.get(header);
        if (value) refreshed.headers.set(header, value);
      }
      response = refreshed;
    },
  });
  await auth?.auth.getClaims();
  return response;
}

export const config = { matcher: ["/", "/sign-in", "/places/:path*", "/api/dashboard/:path*"] };
