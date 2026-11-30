import { Brand } from "@/components/dashboard/navigation";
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
  const { error, preview } = await searchParams;
  const showDevSignIn = process.env.NODE_ENV === "development" && preview !== "1";
  const message = typeof error === "string" && Object.hasOwn(signInErrors, error)
    ? signInErrors[error]
    : undefined;

  return (
    <main className="sign-in-page">
      <div className="sign-in-layout">
        <div className="sign-in-story">
          <img src="/neighborhood.webp" alt="" width={1280} height={853} fetchPriority="high" />
        </div>
        <section className="sign-in-form" aria-labelledby="sign-in">
          <header className="sign-in-brand"><h1><Brand /></h1><ThemeToggle /></header>
          <div>
            <h2 id="sign-in">From the landmark to your door.</h2>
            <p className="sign-in-description">Record your walk so a driver can follow the turns you know by heart.</p>
          </div>
          <div className="sign-in-methods">
            <form action={signInWithGoogle}>
              <button type="submit" className="google-sign-in">
                <img src="/google-g.png" alt="" width={20} height={20} />
                Sign in with Google
              </button>
            </form>
            {showDevSignIn && (
              <form action={signInWithPassword} className="mt-5 grid gap-4 border-t border-border pt-5">
                <label className="grid gap-1.5 text-sm font-medium">
                  Email
                  <input className="h-11 rounded-md border border-border px-3" name="email" type="email" autoComplete="username" required />
                </label>
                <label className="grid gap-1.5 text-sm font-medium">
                  Password
                  <input className="h-11 rounded-md border border-border px-3" name="password" type="password" autoComplete="current-password" required />
                </label>
                <Button type="submit" variant="outline" className="h-11">Sign in with email</Button>
              </form>
            )}
            {message && <p className="mt-4 text-sm text-destructive" role="alert">{message}</p>}
          </div>
        </section>
      </div>
    </main>
  );
}
