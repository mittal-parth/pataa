"use client";

import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

/** Switches themes, using the system preference until the first selection. */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <Button
      type="button"
      variant="outline"
      className="h-11"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      Switch theme
    </Button>
  );
}
