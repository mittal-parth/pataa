/** Brand and parent navigation shared across the Owner's screens. */
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

/** Identifies Pataa with its home-screen mark. */
export function Brand() {
  return <span className="brand"><img src="/pataa.svg" alt="" width="34" height="34" />Pataa</span>;
}

/** Gives every nested screen the same return target when opened directly or from a list. */
export function BackLink({ href, parent }: { href: string; parent: string }) {
  return <Link className="floating-back" href={href} aria-label={`Back to ${parent}`} title={`Back to ${parent}`}>
    <ArrowLeft size={19} aria-hidden="true" />
  </Link>;
}

/** Keeps the screen title, parent and any primary action within reach while scrolling. */
export function PageHeader({ href, parent, children, action, feedback }: {
  href: string; parent: string; children: ReactNode; action?: ReactNode; feedback?: ReactNode;
}) {
  return <header className="walk-toolbar">
    <BackLink href={href} parent={parent} />
    <div className="walk-context"><small>{parent}</small><h1>{children}</h1></div>
    {action}{feedback}
  </header>;
}
