"use client";

import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n";

interface LogoProps {
  size?: number;
  withText?: boolean;
  textClassName?: string;
  variant?: "light" | "dark";
  className?: string;
}

/**
 * Masar X brand lockup — the official MW symbol + Arabic + Latin name.
 * Variant "light" is for dark surfaces (e.g. BrandPanel) and renders the
 * white MW symbol on a glass tile.
 */
export function Logo({
  size = 44,
  withText = true,
  textClassName,
  variant = "dark",
  className,
}: LogoProps) {
  const { t } = useTranslation();

  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark size={size} variant={variant} />
      {withText && (
        <div className="flex flex-col leading-none">
          <span
            className={cn(
              "text-lg font-extrabold tracking-tight",
              variant === "light" ? "text-white" : "text-foreground",
              textClassName
            )}
          >
            {t("common.brandName")}
          </span>
          <span
            className={cn(
              "text-[10px] font-medium tracking-[0.2em] mt-0.5",
              variant === "light" ? "text-white/60" : "text-muted-foreground"
            )}
          >
            {t("common.brandNameEn")}
          </span>
        </div>
      )}
    </div>
  );
}

/** Official MW symbol paths (viewBox 0 0 92 60) — identical to
 *  public/mw-symbol.svg. Scaled into a 96×96 canvas using the same
 *  geometry as the official app icon (translate(9 24) scale(.85)). */
const MW_PATHS = [
  "M4 6Q4 2 10 2H24Q31 2 36 8L52 25 41 37 24 17Q21 14 17 14H9Q4 14 4 10Z",
  "M4 28Q4 24 9 24H23L34 30 25 36H9Q4 36 4 32Z",
  "M4 48Q4 44 10 44H25Q29 44 33 39L64 5Q68 1 75 2H83Q88 2 88 8V50Q88 56 82 56H76Q72 56 72 50V18L43 50Q38 56 29 56H10Q4 56 4 51Z",
];

/**
 * The official Masar X mark — the MW symbol (#FF8748) inside an elegant
 * dark rounded tile, matching the Fusion-V3 aesthetic (dark panels, orange
 * accents). Variant "light" renders the white MW symbol on a subtle glass
 * tile for dark brand surfaces.
 */
export function LogoMark({
  size = 44,
  variant = "dark",
  className,
}: {
  size?: number;
  variant?: "light" | "dark";
  className?: string;
}) {
  const { t } = useTranslation();
  const light = variant === "light";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-label={t("common.brandName")}
      role="img"
    >
      <defs>
        <linearGradient
          id={light ? "mw-tile-light" : "mw-tile-dark"}
          x1="0"
          y1="0"
          x2="1"
          y2="1"
        >
          {light ? (
            <>
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.06" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#2B2622" />
              <stop offset="100%" stopColor="#16120F" />
            </>
          )}
        </linearGradient>
      </defs>
      {/* Rounded brand tile */}
      <rect
        width="96"
        height="96"
        rx="26"
        fill={`url(#${light ? "mw-tile-light" : "mw-tile-dark"})`}
        stroke={light ? "#FFFFFF" : "#FF8748"}
        strokeOpacity={light ? 0.18 : 0.22}
        strokeWidth="1.5"
      />
      {/* The official MW symbol — orange on dark, white on light */}
      <g
        transform="translate(9 24) scale(.85)"
        fill={light ? "#FFFFFF" : "#FF8748"}
      >
        {MW_PATHS.map((d) => (
          <path key={d.slice(0, 24)} d={d} />
        ))}
      </g>
    </svg>
  );
}
