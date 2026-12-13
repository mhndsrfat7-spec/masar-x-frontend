/**
 * Minimal standards-based Code 128 (Code Set B) encoder.
 * Supports printable ASCII characters (32–126), which covers the shipment
 * tracking/reference formats used by the application.
 */
const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
] as const;

export interface Code128Encoding {
  codewords: number[];
  patterns: readonly string[];
  moduleCount: number;
}

/** Returns null rather than silently producing a non-standard barcode. */
export function encodeCode128B(value: string): Code128Encoding | null {
  if (!value || !/^[\x20-\x7E]+$/.test(value)) return null;

  const startCode = 104; // Start Code B
  const dataCodes = Array.from(value, (character) => character.charCodeAt(0) - 32);
  const checksum = dataCodes.reduce(
    (sum, code, index) => sum + code * (index + 1),
    startCode
  ) % 103;
  const codewords = [startCode, ...dataCodes, checksum, 106];
  const patterns = codewords.map((code) => CODE128_PATTERNS[code]);
  const moduleCount = patterns.reduce(
    (sum, pattern) => sum + Array.from(pattern).reduce((n, width) => n + Number(width), 0),
    20 // 10-module quiet zone on both sides
  );

  return { codewords, patterns, moduleCount };
}
