"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

/** Switches themes, using the system preference until the first selection. */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return <Button type="button" size="icon" variant="ghost" aria-label="Switch theme" title="Switch theme"
    onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
    <Moon className="dark:hidden" /><Sun className="hidden dark:block" />
  </Button>;
}
