import type { ReactNode } from "react";
import { requireOwner } from "@/lib/dashboard";

/** Protects every Place screen, including forms that do not load a saved Place. */
export default async function PlacesLayout({ children }: { children: ReactNode }) {
  await requireOwner();
  return children;
}
