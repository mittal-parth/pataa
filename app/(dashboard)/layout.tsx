import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronDown, CircleUserRound, LogOut } from "lucide-react";
import { Brand } from "@/components/dashboard/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { signOut } from "@/app/sign-in/actions";
import { getOwnerId } from "@/lib/auth";

/** Keeps the Owner's collection and account accessible throughout the dashboard. */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  if (!await getOwnerId()) return children;
  return <>
    <a className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-background focus:p-3" href="#dashboard">Skip to content</a>
    <header className="app-header"><div className="header-inner">
      <Link href="/" aria-label="Pataa home"><Brand /></Link>
      <div className="flex items-center gap-2">
        <ThemeToggle />
        <details className="account-menu">
          <summary><CircleUserRound size={18} /><span>Account</span><ChevronDown size={14} /></summary>
          <form action={signOut}><Button variant="ghost"><LogOut />Sign out</Button></form>
        </details>
      </div>
    </div></header>
    <main id="dashboard" className="workspace">{children}</main>
  </>;
}
