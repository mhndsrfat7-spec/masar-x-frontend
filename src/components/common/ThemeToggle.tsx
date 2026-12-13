"use client";

/**
 * ThemeToggle — light / dark / system switcher.
 *
 * Mounted in the Topbar next to the LanguageSwitcher. Uses next-themes' useTheme
 * to set the theme; the ThemeProvider (mounted in layout.tsx) applies the
 * `.dark` class on <html>, which activates the dark palette in globals.css.
 *
 * The button is intentionally self-contained (labels derived from the active
 * locale) so it works without touching the large i18n dictionaries; the
 * accessible label is bilingual.
 */
import { useTheme } from "next-themes";
import { Sun, Moon, Monitor, Check } from "lucide-react";
import { useTranslation } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type ThemeOption = "light" | "dark" | "system";

export function ThemeToggle({ variant = "topbar" }: { variant?: "topbar" | "sidebar" }) {
  const { theme, setTheme } = useTheme();
  const { locale } = useTranslation();

  const isAr = locale === "ar";
  const labels = {
    light: isAr ? "فاتح" : "Light",
    dark: isAr ? "داكن" : "Dark",
    system: isAr ? "النظام" : "System",
    switch: isAr ? "تبديل المظهر" : "Switch theme",
  };

  // next-themes provides the same default on the server and the first client
  // render, then updates this value after reading the user's preference.
  const current = (theme as ThemeOption) || "system";
  const Icon = current === "light" ? Sun : current === "dark" ? Moon : Monitor;

  if (variant === "sidebar") {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-sidebar-border bg-muted/40 p-1.5">
        <div className="flex items-center gap-2 px-2 text-xs font-semibold text-sidebar-foreground">
          <Icon className="h-4 w-4 text-primary shrink-0" />
          <span>{isAr ? "المظهر" : "Theme"}</span>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-card p-0.5 border border-border/60">
          {(["light", "dark", "system"] as ThemeOption[]).map((opt) => {
            const OptIcon = opt === "light" ? Sun : opt === "dark" ? Moon : Monitor;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => setTheme(opt)}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-bold transition-all",
                  current === opt
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
                aria-label={labels[opt]}
              >
                <OptIcon className="h-3 w-3" />
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // topbar (default)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={labels.switch}
          title={labels.switch}
          className="relative flex h-8 sm:h-9 shrink-0 items-center justify-center rounded-full border border-border bg-card px-1.5 sm:px-2 text-foreground hover:border-primary/40 hover:bg-muted transition-colors"
        >
          <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-primary" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[140px]">
        {(["light", "dark", "system"] as ThemeOption[]).map((opt) => {
          const OptIcon = opt === "light" ? Sun : opt === "dark" ? Moon : Monitor;
          return (
            <DropdownMenuItem
              key={opt}
              onClick={() => setTheme(opt)}
              className="flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <OptIcon className="h-4 w-4" />
                {labels[opt]}
              </span>
              {current === opt && <Check className="h-3.5 w-3.5 text-primary" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
