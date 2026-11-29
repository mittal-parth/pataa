import { NextResponse } from "next/server";
import { getAuthClient } from "@/lib/auth";

/** Exchanges the Google authorization code for a dashboard session. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (code) {
    const auth = await getAuthClient();
    const result = await auth?.auth.exchangeCodeForSession(code);
    if (result && !result.error) return NextResponse.redirect(new URL("/", url));
  }
  return NextResponse.redirect(new URL("/sign-in?error=google", url));
}
