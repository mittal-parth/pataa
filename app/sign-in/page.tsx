import { redirect } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { getOwnerId } from "@/lib/auth";
import { signInWithGoogle, signInWithPassword } from "./actions";

const signInErrors: Record<string, string> = {
  credentials: "Sign-in failed. Check your email and password and try again.",
  config: "Supabase sign-in is unavailable. Check the app configuration.",
  google: "Google sign-in could not be completed. Try again.",
};

/** Presents the available sign-in methods for the current environment. */
export default async function SignIn({ searchParams }: PageProps<"/sign-in">) {
  if (await getOwnerId()) redirect("/");
  const { error } = await searchParams;
  const message = typeof error === "string" && Object.hasOwn(signInErrors, error)
    ? signInErrors[error]
    : undefined;

  return (
    <main className="mx-auto w-full max-w-md px-5 py-8">
      <header className="mb-14 flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Pataa</h1>
        <ThemeToggle />
      </header>
      <section className="rounded-xl border border-border p-5 sm:p-7" aria-labelledby="sign-in">
        <h2 id="sign-in" className="mb-5 text-xl font-semibold">Sign in</h2>
        <form action={signInWithGoogle}>
          <Button type="submit" variant="outline" className="h-11 w-full">
            Continue with Google
          </Button>
        </form>
        {process.env.NODE_ENV === "development" && (
          <form action={signInWithPassword} className="mt-5 grid gap-4 border-t border-border pt-5">
            <label className="grid gap-1.5 text-sm font-medium">
              Email
              <input className="h-11 rounded-md border border-border px-3" name="email" type="email" autoComplete="username" required />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Password
              <input className="h-11 rounded-md border border-border px-3" name="password" type="password" autoComplete="current-password" required />
            </label>
            <Button type="submit" className="h-11">Sign in with email</Button>
          </form>
        )}
        {message && <p className="mt-4 text-sm text-destructive" role="alert">{message}</p>}
      </section>
    </main>
  );
}
