"use client";

import { Moon, Sun } from "lucide-react";
import { THEME_KEY } from "@/config/theme";

export function ThemeToggle() {
  const toggle = () => {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
    } catch {
      // Storage can be blocked; the choice then lasts for this page only.
    }
  };
  return (
    <button
      type="button"
      onClick={toggle}
      className="grid size-11 place-items-center rounded-xl text-muted hover:bg-subtle hover:text-ink"
      aria-label="Switch between light and dark theme"
    >
      <Moon aria-hidden className="size-5 dark:hidden" />
      <Sun aria-hidden className="hidden size-5 dark:block" />
    </button>
  );
}
