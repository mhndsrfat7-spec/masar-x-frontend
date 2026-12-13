"use client";

import { useTranslation } from "@/i18n";
import { encodeCode128B } from "@/lib/code128";

interface BarcodeSvgProps {
  /** The exact shipment tracking/reference value to encode. */
  value: string;
  /** Rendered width in CSS pixels. The SVG scales without clipping. */
  width?: number;
  /** Bar height in CSS pixels. */
  height?: number;
  /** Show the human-readable value below the bars. */
  showText?: boolean;
  className?: string;
}

export function BarcodeSvg({
  value,
  width = 360,
  height = 72,
  showText = true,
  className,
}: BarcodeSvgProps) {
  const { t } = useTranslation();
  const encoded = encodeCode128B(value);

  if (!encoded) {
    return (
      <span className={className} role="img" aria-label={t("awbModal.barcodeUnavailableAria")}>
        {value}
      </span>
    );
  }

  const quietZone = 10;
  let cursor = quietZone;
  let isBar = true;
  const bars: Array<{ x: number; width: number }> = [];

  encoded.patterns.forEach((pattern) => {
    Array.from(pattern).forEach((digit) => {
      const elementWidth = Number(digit);
      if (isBar) bars.push({ x: cursor, width: elementWidth });
      cursor += elementWidth;
      isBar = !isBar;
    });
  });

  const totalHeight = showText ? height + 22 : height;

  return (
    <svg
      width={width}
      height={totalHeight}
      viewBox={`0 0 ${encoded.moduleCount} ${totalHeight}`}
      preserveAspectRatio="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label={t("awbModal.barcodeAria", { value })}
      shapeRendering="crispEdges"
      style={{ display: "block", maxWidth: "100%", height: "auto" }}
    >
      <rect width={encoded.moduleCount} height={totalHeight} fill="#fff" />
      {bars.map((bar, index) => (
        <rect key={index} x={bar.x} y={0} width={bar.width} height={height} fill="#000" />
      ))}
      {showText && (
        <text
          x={encoded.moduleCount / 2}
          y={height + 16}
          textAnchor="middle"
          fontSize="12"
          fontWeight="700"
          fontFamily="monospace"
          fill="#000"
        >
          {value}
        </text>
      )}
    </svg>
  );
}
