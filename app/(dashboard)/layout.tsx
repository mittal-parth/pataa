import Link from "next/link";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { signOut } from "@/app/sign-in/actions";
import { requireOwner } from "@/lib/dashboard";

/** Presents the authenticated navigation around the Owner's dashboard. */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  await requireOwner();
  return (
    <div className="mx-auto grid min-h-dvh max-w-6xl grid-rows-[auto_1fr] md:grid-rows-1 md:grid-cols-[13rem_minmax(0,1fr)]">
      <a className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-background focus:p-3" href="#dashboard">Skip to content</a>
      <aside className="flex items-center justify-between gap-4 border-b border-border p-5 md:flex-col md:items-start md:justify-start md:border-r md:border-b-0">
        <Link href="/" className="text-2xl font-semibold tracking-tight">Pataa</Link>
        <div className="flex items-center gap-2 md:flex-wrap">
          <details className="relative">
            <summary className="cursor-pointer rounded-md px-3 py-2 text-sm font-medium hover:bg-accent">Account</summary>
            <form action={signOut} className="absolute right-0 z-10 mt-2 min-w-max rounded-md border border-border bg-background p-2 shadow md:right-auto md:left-0">
              <Button type="submit" variant="ghost">Sign out</Button>
            </form>
          </details>
          <ThemeToggle />
        </div>
      </aside>
      <main id="dashboard" className="min-w-0 px-5 py-6 sm:px-8">{children}</main>
    </div>
  );
}
