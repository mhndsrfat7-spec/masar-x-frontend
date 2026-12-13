"use client";

/**
 * ThemeProvider — wires next-themes to the app.
 *
 * Before this, `globals.css` already defined a full `.dark` variable set and
 * `sonner.tsx` called `useTheme()`, but NO provider was mounted in the layout —
 * so the `.dark` class was never applied to <html> and dark mode was completely
 * dead. Mounting this with `attribute="class"` makes next-themes toggle the
 * `.dark` class on <html>, which activates the dark palette in globals.css.
 *
 * `suppressHydrationWarning` is already set on <html> in layout.tsx, which
 * next-themes requires (it injects the theme class before hydration).
 */
import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";

export type ThemeProviderProps = ComponentProps<typeof NextThemesProvider>;

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return <NextThemesProvider {...props}>{children}</NextThemesProvider>;
}
