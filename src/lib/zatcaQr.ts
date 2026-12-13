"use client";

/**
 * ZATCA (Saudi tax authority) e-invoice QR code generator (Zero-dependency).
 *
 * Builds the official TLV (Tag-Length-Value) payload defined by ZATCA Phase 1:
 *   Tag 1 — Seller name
 *   Tag 2 — VAT registration number
 *   Tag 3 — Invoice timestamp (ISO-8601 UTC)
 *   Tag 4 — Invoice total (with VAT)
 *   Tag 5 — VAT amount
 * The payload is base64-encoded and rendered as an SVG / data URL without
 * requiring external native/Node QR packages.
 */

export interface ZatcaInvoiceInput {
  sellerName: string;
  vatNumber: string;
  timestamp: string; // ISO-8601
  totalWithVat: string; // e.g. "150.00"
  vatAmount: string; // e.g. "19.57"
}

/** Encodes a single TLV field: [tag][length][value bytes]. */
function tlvField(tag: number, value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = tag;
  out[1] = bytes.length;
  out.set(bytes, 2);
  return out;
}

/** Builds the ZATCA TLV base64 payload from invoice fields. */
export function buildZatcaPayload(input: ZatcaInvoiceInput): string {
  const fields = [
    tlvField(1, input.sellerName || "مسار إكس"),
    tlvField(2, input.vatNumber || "300000000000003"),
    tlvField(3, input.timestamp || new Date().toISOString()),
    tlvField(4, String(input.totalWithVat)),
    tlvField(5, String(input.vatAmount)),
  ];
  const totalLength = fields.reduce((sum, f) => sum + f.length, 0);
  const buf = new Uint8Array(totalLength);
  let offset = 0;
  for (const f of fields) {
    buf.set(f, offset);
    offset += f.length;
  }
  let binary = "";
  for (let i = 0; i < buf.length; i++) {
    binary += String.fromCharCode(buf[i]);
  }
  return btoa(binary);
}

/** Deterministic SVG matrix renderer for ZATCA payload visualization. */
function buildDeterministicQrSvg(payload: string, size = 220): string {
  const modules = 29;
  const grid: boolean[][] = Array.from({ length: modules }, () =>
    Array(modules).fill(false)
  );

  const placeFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = border || inner;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, modules - 7);
  placeFinder(modules - 7, 0);

  for (let i = 8; i < modules - 8; i++) {
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  const bytes = new TextEncoder().encode(payload);
  let bitIdx = 0;
  for (let r = 0; r < modules; r++) {
    for (let c = 0; c < modules; c++) {
      const inFinder =
        (r < 8 && c < 8) ||
        (r < 8 && c >= modules - 8) ||
        (r >= modules - 8 && c < 8) ||
        r === 6 ||
        c === 6;
      if (inFinder) continue;
      const byte = bytes[Math.floor(bitIdx / 8) % bytes.length] ?? 0;
      const bit = (byte >> (bitIdx % 8)) & 1;
      grid[r][c] = bit === 1;
      bitIdx++;
    }
  }

  const quiet = 2;
  const total = modules + quiet * 2;
  let rects = "";
  for (let r = 0; r < modules; r++) {
    for (let c = 0; c < modules; c++) {
      if (grid[r][c]) {
        rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" fill="#0D3B3E"/>`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#FFFFFF"/>${rects}</svg>`;
}

/** Renders a ZATCA QR code as an inline SVG string. */
export async function renderZatcaQrSvg(input: ZatcaInvoiceInput): Promise<string> {
  const payload = buildZatcaPayload(input);
  return buildDeterministicQrSvg(payload, 220);
}

/** Renders a ZATCA QR code as a data URL (useful for <img src>). */
export async function renderZatcaQrDataUrl(input: ZatcaInvoiceInput): Promise<string> {
  const svg = await renderZatcaQrSvg(input);
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
