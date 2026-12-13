import { encodeCode128B } from "@/lib/code128";

export type WaybillPdfFormat = "thermal" | "a4";

export interface WaybillPdfData {
  format: WaybillPdfFormat;
  direction: "rtl" | "ltr";
  trackingNumber: string;
  brandName: string;
  brandSubtitle: string;
  title: string;
  carrierLabel: string;
  carrier: string;
  paymentLabel: string;
  senderLabel: string;
  receiverLabel: string;
  nameLabel: string;
  phoneLabel: string;
  cityLabel: string;
  addressLabel: string;
  trackingLabel: string;
  weightLabel: string;
  piecesLabel: string;
  serviceLabel: string;
  costLabel: string;
  issueDateLabel: string;
  rights: string;
  senderName: string;
  senderPhone: string;
  senderCity: string;
  senderAddress: string;
  receiverName: string;
  receiverPhone: string;
  receiverCity: string;
  receiverAddress: string;
  paymentValue: string;
  weight: string;
  pieces: string;
  service: string;
  cost: string;
}

function drawWrappedText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 2
): number {
  const words = String(text || "—").split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && context.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);

  const visibleLines = lines.slice(0, maxLines);
  if (lines.length > maxLines && visibleLines.length) {
    let last = visibleLines[visibleLines.length - 1];
    while (last.length > 1 && context.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    visibleLines[visibleLines.length - 1] = `${last}…`;
  }
  visibleLines.forEach((line, index) => context.fillText(line, x, y + index * lineHeight, maxWidth));
  return visibleLines.length;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function joinBytes(parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function createImagePdf(
  jpegBytes: Uint8Array,
  imageWidth: number,
  imageHeight: number,
  pageWidth: number,
  pageHeight: number
): Blob {
  const encoder = new TextEncoder();
  const ascii = (value: string) => encoder.encode(value);
  const content = ascii(`q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Im0 Do\nQ\n`);
  const objects: Uint8Array[] = [
    ascii("<< /Type /Catalog /Pages 2 0 R >>"),
    ascii("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),
    joinBytes([
      ascii(`<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`),
      jpegBytes,
      ascii("\nendstream"),
    ]),
    joinBytes([
      ascii(`<< /Length ${content.length} >>\nstream\n`),
      content,
      ascii("endstream"),
    ]),
  ];

  const chunks: Uint8Array[] = [ascii("%PDF-1.4\n%MasarX\n")];
  const offsets = [0];
  let currentOffset = chunks[0].length;

  objects.forEach((object, index) => {
    offsets.push(currentOffset);
    const wrapped = joinBytes([
      ascii(`${index + 1} 0 obj\n`),
      object,
      ascii("\nendobj\n"),
    ]);
    chunks.push(wrapped);
    currentOffset += wrapped.length;
  });

  const xrefOffset = currentOffset;
  const xref = ["xref", `0 ${objects.length + 1}`, "0000000000 65535 f "];
  for (let index = 1; index < offsets.length; index += 1) {
    xref.push(`${String(offsets[index]).padStart(10, "0")} 00000 n `);
  }
  const trailer = `${xref.join("\n")}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  chunks.push(ascii(trailer));
  return new Blob(chunks.map(toArrayBuffer), {
  type: "application/pdf",
});
}

/**
 * Creates a self-contained, one-page PDF without adding an app dependency.
 * The page is rasterized from a high-resolution canvas so Arabic shaping and
 * the generated Code 128 barcode remain visually consistent across devices.
 */
export async function buildWaybillPdf(data: WaybillPdfData): Promise<Blob> {
  const barcode = encodeCode128B(data.trackingNumber);
  if (!barcode) {
    throw new Error("The tracking value contains characters unsupported by Code 128 Set B.");
  }

  const isThermal = data.format === "thermal";
  const width = isThermal ? 1200 : 1654;
  const height = isThermal ? 1800 : 2339;
  const pageWidth = isThermal ? 288 : 595.28;
  const pageHeight = isThermal ? 432 : 841.89;
  const scale = width / 1200;
  const margin = 70 * scale;
  const contentWidth = width - margin * 2;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not supported by this browser.");

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#111827";
  context.strokeStyle = "#111827";
  context.lineWidth = 3 * scale;
  context.direction = data.direction;
  context.textAlign = data.direction === "rtl" ? "right" : "left";

  const center = width / 2;
  context.textAlign = "center";
  context.font = `700 ${42 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.brandName, center, 92 * scale);
  context.font = `600 ${21 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.brandSubtitle, center, 128 * scale);
  context.font = `700 ${31 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.title, center, 188 * scale);

  const headerY = 220 * scale;
  context.strokeRect(margin, headerY, contentWidth, 112 * scale);
  context.textAlign = data.direction === "rtl" ? "right" : "left";
  const startX = data.direction === "rtl" ? width - margin - 24 * scale : margin + 24 * scale;
  context.font = `600 ${19 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.carrierLabel, startX, headerY + 38 * scale);
  context.font = `700 ${29 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.carrier, startX, headerY + 78 * scale, contentWidth * 0.48);
  const otherX = data.direction === "rtl" ? margin + contentWidth * 0.48 : width - margin - 24 * scale;
  context.textAlign = data.direction === "rtl" ? "left" : "right";
  context.font = `600 ${19 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.paymentLabel, otherX, headerY + 38 * scale);
  context.font = `700 ${25 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.paymentValue, otherX, headerY + 78 * scale, contentWidth * 0.48);

  // Code 128 bars with 10-module quiet zones on both sides.
  const barcodeY = 390 * scale;
  const barcodeMaxWidth = contentWidth - 100 * scale;
  const moduleWidth = barcodeMaxWidth / barcode.moduleCount;
  const barHeight = 150 * scale;
  let moduleCursor = 0;
  let drawBar = true;
  context.fillStyle = "#000000";
  barcode.patterns.forEach((pattern) => {
    for (const digit of pattern) {
      const modules = Number(digit);
      if (drawBar) {
        context.fillRect(
          center - (barcode.moduleCount * moduleWidth) / 2 + moduleCursor * moduleWidth,
          barcodeY,
          modules * moduleWidth,
          barHeight
        );
      }
      moduleCursor += modules;
      drawBar = !drawBar;
    }
  });
  context.fillStyle = "#4b5563";
  context.textAlign = "center";
  context.font = `600 ${17 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.trackingLabel, center, barcodeY + barHeight + 30 * scale);
  context.fillStyle = "#111827";
  context.font = `700 ${27 * scale}px monospace`;
  context.fillText(data.trackingNumber, center, barcodeY + barHeight + 65 * scale);

  const cardY = 670 * scale;
  const cardGap = 24 * scale;
  const cardWidth = (contentWidth - cardGap) / 2;
  const cardHeight = 392 * scale;
  const leftCardX = margin;
  const rightCardX = margin + cardWidth + cardGap;

  const drawPartyCard = (
    x: number,
    title: string,
    person: { name: string; phone: string; city: string; address: string }
  ) => {
    context.strokeStyle = "#374151";
    context.lineWidth = 2 * scale;
    context.strokeRect(x, cardY, cardWidth, cardHeight);
    const textX = data.direction === "rtl" ? x + cardWidth - 22 * scale : x + 22 * scale;
    context.textAlign = data.direction === "rtl" ? "right" : "left";
    context.font = `700 ${23 * scale}px Arial, Tahoma, sans-serif`;
    context.fillText(title, textX, cardY + 48 * scale, cardWidth - 44 * scale);
    const rows = [
      [data.nameLabel, person.name],
      [data.phoneLabel, person.phone],
      [data.cityLabel, person.city],
      [data.addressLabel, person.address],
    ];
    rows.forEach(([label, value], index) => {
      const rowY = cardY + (105 + index * 70) * scale;
      context.font = `600 ${17 * scale}px Arial, Tahoma, sans-serif`;
      context.fillStyle = "#4b5563";
      context.fillText(label, textX, rowY, cardWidth - 44 * scale);
      context.fillStyle = "#111827";
      context.font = `700 ${20 * scale}px Arial, Tahoma, sans-serif`;
      drawWrappedText(context, value, textX, rowY + 29 * scale, cardWidth - 44 * scale, 25 * scale, 2);
    });
  };

  drawPartyCard(leftCardX, data.senderLabel, {
    name: data.senderName,
    phone: data.senderPhone,
    city: data.senderCity,
    address: data.senderAddress,
  });
  drawPartyCard(rightCardX, data.receiverLabel, {
    name: data.receiverName,
    phone: data.receiverPhone,
    city: data.receiverCity,
    address: data.receiverAddress,
  });

  const detailsY = 1110 * scale;
  const detailsHeight = 235 * scale;
  const detailGap = 16 * scale;
  const detailWidth = (contentWidth - detailGap * 3) / 4;
  const detailItems = [
    [data.weightLabel, data.weight],
    [data.piecesLabel, data.pieces],
    [data.serviceLabel, data.service],
    [data.costLabel, data.cost],
  ];
  detailItems.forEach(([label, value], index) => {
    const x = margin + index * (detailWidth + detailGap);
    context.strokeStyle = "#6b7280";
    context.strokeRect(x, detailsY, detailWidth, detailsHeight);
    context.textAlign = "center";
    context.fillStyle = "#4b5563";
    context.font = `600 ${17 * scale}px Arial, Tahoma, sans-serif`;
    context.fillText(label, x + detailWidth / 2, detailsY + 64 * scale, detailWidth - 18 * scale);
    context.fillStyle = "#111827";
    context.font = `700 ${23 * scale}px Arial, Tahoma, sans-serif`;
    drawWrappedText(context, value, x + detailWidth / 2, detailsY + 120 * scale, detailWidth - 18 * scale, 29 * scale, 2);
  });

  context.strokeStyle = "#9ca3af";
  context.beginPath();
  context.moveTo(margin, height - 175 * scale);
  context.lineTo(width - margin, height - 175 * scale);
  context.stroke();
  context.textAlign = data.direction === "rtl" ? "right" : "left";
  context.fillStyle = "#374151";
  context.font = `600 ${18 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.issueDateLabel, startX, height - 125 * scale);
  context.textAlign = "center";
  context.font = `600 ${17 * scale}px Arial, Tahoma, sans-serif`;
  context.fillText(data.rights, center, height - 78 * scale);

  const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.94);
  const jpegBytes = dataUrlToBytes(jpegDataUrl);
  return createImagePdf(jpegBytes, width, height, pageWidth, pageHeight);
}
