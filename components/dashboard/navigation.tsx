/** Brand and parent navigation shared across the Owner's screens. */
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

/** Identifies Pataa with its home-screen mark. */
export function Brand() {
  return <span className="brand"><img src="/pataa.svg" alt="" width="34" height="34" />Pataa</span>;
}

/** Returns to a known parent even when the page was opened from a bookmark. */
export function PageHeader({ href, parent, children }: { href: string; parent: string; children: ReactNode }) {
  return <header className="page-header">
    <Link className="back-link" href={href}><ArrowLeft size={17} />{parent}</Link>
    <h1 className="page-title">{children}</h1>
  </header>;
}
