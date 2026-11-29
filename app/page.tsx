import { ThemeToggle } from "@/components/theme-toggle";

/** Provides a minimal screen for verifying the Phase 0 application setup. */
export default function Home() {
  return (
    <main className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-6">
      <h1 className="text-2xl font-semibold tracking-tight">Pataa</h1>
      <ThemeToggle />
    </main>
  );
}
