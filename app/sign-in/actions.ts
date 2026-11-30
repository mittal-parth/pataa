"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthClient } from "@/lib/auth";

/** Signs into the dashboard with the development email form. */
export async function signInWithPassword(form: FormData) {
  if (process.env.NODE_ENV !== "development") redirect("/sign-in");

  const email = form.get("email");
  const password = form.get("password");
  if (typeof email !== "string" || !email.trim() || typeof password !== "string" || !password) {
    redirect("/sign-in?dev=1&error=credentials");
  }

  const auth = await getAuthClient();
  if (!auth) redirect("/sign-in?dev=1&error=config");
  const { error } = await auth.auth.signInWithPassword({ email: email.trim(), password });
  if (error) redirect("/sign-in?dev=1&error=credentials");
  redirect("/");
}

/** Starts the Google sign-in flow and requests a code for the local callback. */
export async function signInWithGoogle() {
  const auth = await getAuthClient();
  const origin = (await headers()).get("origin");
  if (!auth || !origin) redirect("/sign-in?error=config");

  const { data, error } = await auth.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: new URL("/auth/callback", origin).href },
  });
  if (error || !data.url) redirect("/sign-in?error=google");
  redirect(data.url);
}

/** Ends the session for this browser only. */
export async function signOut() {
  const auth = await getAuthClient();
  await auth?.auth.signOut({ scope: "local" });
  redirect("/sign-in");
}
